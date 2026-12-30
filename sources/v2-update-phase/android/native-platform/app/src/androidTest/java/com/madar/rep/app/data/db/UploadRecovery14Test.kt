package com.madar.rep.app.data.db

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import androidx.room.Room
import androidx.room.withTransaction
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.madar.rep.app.core.MadarTime
import com.madar.rep.app.data.api.ApiLocation
import com.madar.rep.app.data.api.MadarApi
import com.madar.rep.app.data.session.SecureSessionStore
import com.madar.rep.app.data.session.SessionGateway
import com.madar.rep.app.data.sync.AutomaticDiagnostics
import com.madar.rep.app.data.sync.SyncEngine
import com.madar.rep.app.data.sync.SyncScheduler
import java.io.File
import java.net.URL
import java.security.MessageDigest
import java.util.UUID
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class UploadRecovery14Test {
    @Test
    fun committedUploadWithLostResponseRecoversAfterRoomReopen() = runBlocking {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val origin = "https://localhost:18443"
        fun control(path: String) = URL(origin + "/__test/" + path).readText()
        val info = JSONObject(control("info"))
        val cardId = info.getLong("cardId")
        val gateway = SessionGateway(SecureSessionStore(context))
        val session = gateway.login(origin, "android-rep", "Synthetic-Android-14-password!")
        val now = System.currentTimeMillis()
        val location = ApiLocation(30.0, 31.0, 5f, MadarTime.isoUtc(now))
        val uuid = UUID.randomUUID().toString()
        MadarApi(origin).startWork(session.token, cardId, uuid, location)

        val permission = Manifest.permission.CAMERA
        if (context.checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
            instrumentation.uiAutomation.grantRuntimePermission(context.packageName, permission)
        }
        assertEquals(PackageManager.PERMISSION_GRANTED, context.checkSelfPermission(permission))

        val folder = File(context.filesDir, "synthetic-14-" + UUID.randomUUID()).apply { mkdirs() }
        val files = listOf("before", "after").mapIndexed { index, phase ->
            val file = File(folder, phase + if (index == 0) ".jpg" else ".webp")
            val bitmap = Bitmap.createBitmap(32, 32, Bitmap.Config.ARGB_8888)
            bitmap.eraseColor(if (index == 0) Color.BLUE else Color.GREEN)
            file.outputStream().use {
                bitmap.compress(if (index == 0) Bitmap.CompressFormat.JPEG else Bitmap.CompressFormat.WEBP, 90, it)
            }
            bitmap.recycle()
            val digest = MessageDigest.getInstance("SHA-256").digest(file.readBytes())
                .joinToString("") { "%02x".format(it) }
            PhotoEntity(id = UUID.randomUUID().toString(), visitUuid = uuid, phase = phase, position = 0,
                originalPath = file.path, processedPath = file.path, capturedAt = now, sha256 = digest,
                sizeBytes = file.length(), mimeType = if (index == 0) "image/jpeg" else "image/webp", createdAt = now)
        }
        val name = "upload-14-" + UUID.randomUUID() + ".sqlite"
        fun open() = Room.databaseBuilder(context, MadarDatabase::class.java, name).build()
        var db = open()
        try {
            db.withTransaction {
                db.visits().upsert(VisitEntity(visitUuid = uuid, ownerRepId = session.ownerScopeId,
                    cardId = cardId, machineCode = info.getString("machineCode"), regionName = "East",
                    capturedAt = now, createdAt = now, updatedAt = now, state = VisitState.QUEUED,
                    latitude = 30.0, longitude = 31.0, locationAccuracy = 5f, locationCapturedAt = now,
                    locationProvider = "gps", contentHash = "synthetic-14"))
                files.forEach { db.photos().insertNew(it) }
                db.actionQueue().append(ActionQueueEntity(uuid, session.ownerScopeId, "visit", "synthetic-14", now))
            }
            fun engine() = SyncEngine(context, db, gateway, diagnostics = AutomaticDiagnostics(db, SyncScheduler(context)))
            val first = engine().run()
            assertTrue(first.transientFailures > 0)
            assertTrue(db.photos().forVisit(uuid).none { it.uploaded })
            assertTrue(files.all { File(it.originalPath).isFile })
            db.close()
            db = open()
            assertTrue(db.visits().find(uuid) != null)
            control("release")
            val second = engine().run(forceRetryWait = true)
            assertTrue(second.acknowledged > 0)
            assertEquals(VisitState.PENDING_REVIEW, db.visits().find(uuid)!!.state)
            assertTrue(db.photos().forVisit(uuid).all { it.uploaded })
            assertTrue(files.all { File(it.originalPath).isFile })
            val check = URL(origin + "/__test/assert").openConnection()
            check.setRequestProperty("X-Synthetic-Photo-Hashes", files.map { it.sha256 }.reversed().joinToString(","))
            val result = JSONObject(check.getInputStream().bufferedReader().use { it.readText() })
            assertEquals(1, result.getInt("visits"))
            assertEquals(2, result.getInt("photos"))
            assertTrue(result.getBoolean("valid"))
            assertTrue(result.getInt("dropped") > 0)
        } finally {
            db.close()
            context.deleteDatabase(name)
            folder.deleteRecursively()
        }
    }
}

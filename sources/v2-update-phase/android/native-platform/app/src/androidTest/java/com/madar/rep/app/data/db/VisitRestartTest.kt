package com.madar.rep.app.data.db

import androidx.room.Room
import androidx.room.withTransaction
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.security.MessageDigest
import java.util.UUID
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class VisitRestartTest {
    @Test
    fun interruptedVisitSurvivesDatabaseReopenWithoutReplacingPhotos() = runBlocking {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val name = "visit-restart-${UUID.randomUUID()}.sqlite"
        val photoFile = File.createTempFile("visit-restart-", ".jpg", context.cacheDir)
        val bytes = "synthetic-photo".toByteArray()
        photoFile.writeBytes(bytes)
        val hash = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
        val uuid = UUID.randomUUID().toString()
        fun open() = Room.databaseBuilder(context, MadarDatabase::class.java, name).build()
        var db = open()
        try {
            val visit = VisitEntity(visitUuid = uuid, ownerRepId = 7, cardId = 9, machineCode = "M1",
                regionName = "East", capturedAt = 100, createdAt = 100, updatedAt = 100,
                state = VisitState.SYNCING, contentHash = "synthetic-identity")
            db.withTransaction {
                db.visits().upsert(visit)
                db.photos().insertNew(PhotoEntity(id = "photo", visitUuid = uuid, phase = "before", position = 0,
                    originalPath = photoFile.path, processedPath = photoFile.path, capturedAt = 100,
                    sha256 = hash, sizeBytes = bytes.size.toLong(), createdAt = 100))
                db.actionQueue().append(ActionQueueEntity(uuid, 7, "visit", visit.contentHash, 100))
            }
            db.close()
            db = open()
            assertEquals(listOf(uuid), db.visits().dueForSync(7, 200).map { it.visitUuid })
            assertTrue(db.visits().dueForSync(8, 200).isEmpty())
            val restored = db.visits().find(uuid)!!
            db.visits().upsert(restored.copy(state = VisitState.PENDING_REVIEW))
            val photos = db.photos().forVisit(uuid)
            assertEquals(1, photos.size)
            assertEquals(hash, photos[0].sha256)
            assertTrue(File(photos[0].originalPath).readBytes().contentEquals(bytes))
        } finally {
            db.close()
            context.deleteDatabase(name)
            photoFile.delete()
        }
    }
}

package com.madar.rep.app.media

import com.madar.rep.app.AppContainer
import com.madar.rep.app.core.SupportDiagnostics
import com.madar.rep.app.data.api.DiagnosticFailure
import com.madar.rep.app.data.api.DiagnosticOperation
import com.madar.rep.app.data.db.PhotoEntity
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Off-thread, bounded-concurrency processor for private photo evidence.
 *
 * Ensures the camera shutter can immediately accept consecutive shots after the fast
 * durable commit, while background workers handle heavy image rendering (scaling,
 * typography canvas, JPEG re-encoding, and SHA-256 calculation) with bounded concurrency (2 threads)
 * to prevent UI thread starvation or out-of-memory crashes on low-resource devices.
 */
object PhotoProcessingPipeline {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default.limitedParallelism(2))
    private val activeTasks = ConcurrentHashMap<String, Boolean>()

    fun isProcessing(photoId: String): Boolean = activeTasks[photoId] == true

    fun enqueue(
        photo: PhotoEntity,
        ownerRepId: Long,
        container: AppContainer,
        onComplete: ((PhotoEntity) -> Unit)? = null,
    ) {
        val photoId = photo.id
        if (activeTasks.putIfAbsent(photoId, true) != null) return

        scope.launch {
            try {
                // 1. Watermark rendering, JPEG compression, and SHA-256
                val processed = withContext(Dispatchers.IO) {
                    container.photoStore.renderWatermark(photo)
                }

                // 2. Persist processed metadata (size, hash, watermark text) to Room
                val saved = withContext(Dispatchers.IO) {
                    container.database.photos().updateProcessed(
                        processed.id, processed.processedPath, processed.watermarkText, processed.sha256, processed.sizeBytes,
                    )
                }
                if (saved == 0) return@launch

                onComplete?.invoke(processed)
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                SupportDiagnostics.record("watermark", "render_failed")
                container.automaticDiagnostics.record(
                    ownerRepId, DiagnosticOperation.PHOTO_PROCESSING, DiagnosticFailure.RENDER_FAILED, schedule = true,
                )
            } finally {
                activeTasks.remove(photoId)
            }
        }
    }
}

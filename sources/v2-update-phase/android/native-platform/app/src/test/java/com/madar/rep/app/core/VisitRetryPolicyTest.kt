package com.madar.rep.app.core

import org.junit.Assert.assertEquals
import org.junit.Test

class VisitRetryPolicyTest {
    @Test fun visitResponsesKeepUnacknowledgedWorkForRetryOrReview() {
        assertEquals(SyncSignal.RETRY, SyncPolicy.classify(200))
        assertEquals(SyncSignal.RETRY, SyncPolicy.classify(503))
        assertEquals(SyncSignal.PROCESSING, SyncPolicy.classify(202, false, "processing"))
        assertEquals(SyncSignal.NEEDS_REVIEW, SyncPolicy.classify(403, message = "assignment removed"))
        assertEquals(SyncSignal.NEEDS_REVIEW, SyncPolicy.classify(409, message = "photo missing"))
        assertEquals(SyncSignal.ACK, SyncPolicy.classify(200, true, "pending_review"))
    }
}

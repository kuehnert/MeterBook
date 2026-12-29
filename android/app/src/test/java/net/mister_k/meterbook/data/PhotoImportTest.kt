package net.mister_k.meterbook.data

import java.time.Instant
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PhotoImportTest {
    private val berlin = ZoneId.of("Europe/Berlin")

    @Test
    fun `mit Zeitzone gilt diese`() {
        assertEquals(Instant.parse("2026-12-28T10:05:00Z"), parseExifTime("2026:12:28 18:05:00", "+08:00", berlin))
    }

    @Test
    fun `ohne Zeitzone gilt die des Geraets`() {
        assertEquals(Instant.parse("2026-12-28T17:05:00Z"), parseExifTime("2026:12:28 18:05:00", null, berlin))
    }

    @Test
    fun `fehlende oder unsinnige Angaben`() {
        assertNull(parseExifTime(null, null, berlin))
        assertNull(parseExifTime("0000:00:00 00:00:00", null, berlin))
    }
}

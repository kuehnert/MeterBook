package net.mister_k.meterbook.data

import android.content.Context
import android.net.Uri
import android.provider.MediaStore
import androidx.exifinterface.media.ExifInterface
import java.io.File
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

private val EXIF_FORMAT = DateTimeFormatter.ofPattern("yyyy:MM:dd HH:mm:ss")

/** Aufnahmezeit aus EXIF-Angaben; ohne Zeitzone gilt die des Geräts. null, wenn unlesbar. */
fun parseExifTime(dateTime: String?, offset: String?, zone: ZoneId = ZoneId.systemDefault()): Instant? {
    val local = runCatching { LocalDateTime.parse(dateTime!!.trim(), EXIF_FORMAT) }.getOrNull() ?: return null
    val exact = runCatching { ZoneOffset.of(offset!!.trim()) }.getOrNull()
    return if (exact != null) local.toInstant(exact) else local.atZone(zone).toInstant()
}

/** Zeitpunkte aus der Zukunft oder vor 2000 stammen von einer falsch gestellten Kamera. */
private fun Instant.plausible() = isAfter(Instant.parse("2000-01-01T00:00:00Z")) && isBefore(Instant.now().plusSeconds(600))

/**
 * Wann wurde das Bild aufgenommen? Beim Verkleinern gehen die EXIF-Daten verloren, deshalb hier
 * lesen und mitschicken. Ohne EXIF (z. B. aus WhatsApp) gilt das Datum aus der Mediathek.
 */
private fun takenAt(context: Context, uri: Uri, file: File): Instant? {
    val exif = runCatching {
        ExifInterface(file.absolutePath).let {
            parseExifTime(it.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL), it.getAttribute(ExifInterface.TAG_OFFSET_TIME_ORIGINAL))
                ?: parseExifTime(it.getAttribute(ExifInterface.TAG_DATETIME_DIGITIZED), it.getAttribute(ExifInterface.TAG_OFFSET_TIME_DIGITIZED))
        }
    }.getOrNull()
    if (exif?.plausible() == true) return exif
    return runCatching {
        context.contentResolver.query(uri, arrayOf(MediaStore.MediaColumns.DATE_TAKEN), null, null, null)?.use { c ->
            if (c.moveToFirst() && !c.isNull(0)) Instant.ofEpochMilli(c.getLong(0)) else null
        }
    }.getOrNull()?.takeIf { it.plausible() }
}

/**
 * Legt ein ausgewähltes Bild in den Foto-Eingang. Wirft, wenn die Datei kein lesbares Bild ist.
 * @return false, wenn die Aufnahmezeit unbekannt ist (dann gilt jetzt)
 */
fun importPhoto(context: Context, inbox: PhotoInbox, uri: Uri, meterId: String?): Boolean {
    val stamp = System.nanoTime()
    val source = File(context.cacheDir, "import_$stamp")
    val target = File(context.cacheDir, "prep_$stamp.jpg")
    try {
        context.contentResolver.openInputStream(uri)?.use { input -> source.outputStream().use { input.copyTo(it) } }
            ?: error("Bild nicht verfügbar")
        val taken = takenAt(context, uri, source)
        val prepared = prepareForUpload(source, target)
        // Unverändert zurück heißt: ließ sich nicht dekodieren
        if (prepared == source) error("kein lesbares Bild")
        inbox.add(prepared, meterId, (taken ?: Instant.now()).toString())
        return taken != null
    } finally {
        source.delete()
        target.delete()
    }
}

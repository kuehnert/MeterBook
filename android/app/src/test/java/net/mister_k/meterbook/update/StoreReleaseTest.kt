package net.mister_k.meterbook.update

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class StoreReleaseTest {
    private val store = "https://store.example.com/meterbook"
    private val sha = "9f2c" + "0".repeat(60)

    private fun latest(path: String = "0.10.0/meterbook-0.10.0.apk", platform: String = "android") = """
        {"channel":"stable","app":"meterbook","version":"0.10.0",
         "files":[
           {"name":"x.zip","kind":"app","platform":"windows-x64","size":1,"sha256":"$sha","path":"0.10.0/x.zip","url":"https://evil.example/x.zip"},
           {"name":"a.apk","kind":"apk","platform":"$platform","size":5019287,"sha256":"${sha.uppercase()}","path":"$path","url":"https://evil.example/a.apk"}
         ]}
    """.trimIndent()

    @Test
    fun versionenNumerischVergleichen() {
        assertTrue(AppVersion.parse("0.10.0")!! > AppVersion.parse("0.9.9")!!)
        assertEquals(AppVersion.parse("1.0"), AppVersion.parse("1.0.0"))
        assertEquals(AppVersion.parse("0.4.0-dev"), AppVersion.parse("0.4.0"))
        assertNull(AppVersion.parse("beta"))
        assertNull(AppVersion.parse(null))
    }

    @Test
    fun apkAusStoreUndPfad() {
        val r = StoreRelease.parse(latest(), "$store/")
        assertEquals("0.10.0", r.version.toString())
        assertEquals("$store/0.10.0/meterbook-0.10.0.apk?via=update", r.url)
        assertEquals(5019287L, r.size)
        assertEquals(sha, r.sha256)
        assertEquals("$store/latest.json?v=0.4.0", StoreRelease.latestUrl("$store/", "0.4.0"))
    }

    @Test
    fun kaputteAntwortenAbgelehnt() {
        for (json in listOf(latest(platform = "windows"), "[]", """{"files":[]}""", """{"version":"1.0.0"}""")) {
            assertThrows(IllegalArgumentException::class.java) { StoreRelease.parse(json, store) }
        }
    }

    @Test
    fun boesePfadeAbgelehnt() {
        for (p in listOf("../x.apk", "https://evil.example/a.apk", "/0.10.0/a.apk", "0.10.0\\a.apk", "", "a.apk?x=1", "a b.apk")) {
            assertFalse(p, StoreRelease.safePath(p))
            assertThrows(IllegalArgumentException::class.java) { StoreRelease.parse(latest(path = p.replace("\\", "\\\\")), store) }
        }
    }
}

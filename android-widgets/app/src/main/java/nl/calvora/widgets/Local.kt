package nl.calvora.widgets

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.SecretKey

internal const val ORIGIN = "https://app.calvora.nl"
internal const val SETTINGS = "/personal-finance/widgets"
internal const val RELEASES = "https://github.com/dylanvroegop/studio/releases"
internal fun prefs(c: Context) = c.getSharedPreferences("widget-config", Context.MODE_PRIVATE)
internal fun encode(bytes: ByteArray): String = Base64.encodeToString(bytes, Base64.NO_WRAP)
internal object Local {
    private fun store() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    @Synchronized fun publicKey(): String {
        val ks = store()
        if (!ks.containsAlias("proof")) {
            KeyPairGenerator.getInstance("EC", "AndroidKeyStore").apply {
                initialize(KeyGenParameterSpec.Builder("proof", KeyProperties.PURPOSE_SIGN)
                    .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                    .setDigests(KeyProperties.DIGEST_SHA256).build())
                generateKeyPair()
            }
        }
        return encode(store().getCertificate("proof").publicKey.encoded)
    }
    fun sign(value: String): String = Signature.getInstance("SHA256withECDSA").run {
        initSign(store().getKey("proof", null) as java.security.PrivateKey)
        update(value.toByteArray(Charsets.UTF_8))
        encode(sign())
    }
    @Synchronized private fun key(): SecretKey {
        val ks = store()
        (ks.getKey("cache", null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder("cache", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }
    fun save(c: Context, data: JSONObject) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val body = cipher.doFinal(data.toString().toByteArray(Charsets.UTF_8))
        check(prefs(c).edit().putString("cache", encode(cipher.iv + body)).putString("state", "").commit())
    }
    fun read(c: Context): JSONObject? = runCatching {
        val bytes = Base64.decode(prefs(c).getString("cache", null) ?: return null, Base64.DEFAULT)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, 12))
        JSONObject(String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8))
    }.getOrNull()
    fun disconnect(c: Context) {
        prefs(c).edit().remove("id").remove("cache").putString("state","Koppel opnieuw").commit()
        val ks = store()
        listOf("proof","cache").forEach { if (ks.containsAlias(it)) ks.deleteEntry(it) }
    }
}
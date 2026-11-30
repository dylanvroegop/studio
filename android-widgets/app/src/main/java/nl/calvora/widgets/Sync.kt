package nl.calvora.widgets

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import androidx.glance.appwidget.updateAll
import androidx.work.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.URL
import java.util.UUID
import java.util.concurrent.TimeUnit
import javax.net.ssl.HttpsURLConnection

internal class HttpError(val status: Int): Exception()
internal fun request(url: String, data: JSONObject? = null, headers: Map<String,String> = emptyMap()): JSONObject {
    val conn = URL(url).openConnection() as HttpsURLConnection
    try {
        conn.instanceFollowRedirects=false
        conn.connectTimeout=12000
        conn.readTimeout=45000
        conn.useCaches=false
        headers.forEach { (k,v) -> conn.setRequestProperty(k,v) }
        if (data != null) {
            conn.requestMethod="POST"
            conn.doOutput=true
            conn.setRequestProperty("Content-Type","application/json")
            conn.outputStream.use { it.write(data.toString().toByteArray(Charsets.UTF_8)) }
        }
        if(conn.responseCode !in 200..299) throw HttpError(conn.responseCode)
        return JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
    } finally { conn.disconnect() }
}
internal fun pair(c:Context,code:String) {
    val data=JSONObject().put("code",code.trim().lowercase()).put("pub",Local.publicKey()).put("name",android.os.Build.MODEL.take(80))
    val id=request(ORIGIN+"/api/widgets/pair",data).getString("id")
    require(id.matches(Regex("[a-f0-9]{64}")))
    prefs(c).edit().remove("cache").putString("id",id).putString("state","Gekoppeld").commit()
}
internal object Schedule {
    fun periodic(c:Context) {
        WorkManager.getInstance(c).enqueueUniquePeriodicWork("widget-periodic",ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<SyncWorker>(15,TimeUnit.MINUTES).build())
    }
    fun now(c:Context) {
        WorkManager.getInstance(c).enqueueUniqueWork("widget-refresh",ExistingWorkPolicy.KEEP,
            OneTimeWorkRequestBuilder<SyncWorker>().setBackoffCriteria(BackoffPolicy.EXPONENTIAL,30,TimeUnit.SECONDS).build())
    }
}
class BootReceiver: BroadcastReceiver() {
    override fun onReceive(context:Context,intent:Intent) {
        if(intent.action==Intent.ACTION_BOOT_COMPLETED){Schedule.periodic(context);Schedule.now(context)}
    }
}
class SyncWorker(c:Context,p:WorkerParameters):CoroutineWorker(c,p) {
    override suspend fun doWork():Result=withContext(Dispatchers.IO) {
        val c=applicationContext
        val p=prefs(c)
        val id=p.getString("id",null)?:return@withContext Result.success()
        val result=try {
            if(c.getSystemService(ConnectivityManager::class.java).activeNetwork==null)throw java.io.IOException()
            val stamp=System.currentTimeMillis().toString()
            val nonce=UUID.randomUUID().toString()
            val proof=Local.sign(listOf("calvora-widgets-v1","GET","/api/widgets/snapshot",id,stamp,nonce).joinToString("\n"))
            val data=request(ORIGIN+"/api/widgets/snapshot",headers=mapOf("X-Device" to id,"X-Time" to stamp,"X-Nonce" to nonce,"X-Proof" to proof))
            require(data.getJSONArray("items").length()>0)
            if(p.getString("id",null)==id)Local.save(c,withLastKnown(data,Local.read(c)))
            Result.success()
        }catch(e:HttpError){
            if(p.getString("id",null)==id){
                if(e.status==401)Local.disconnect(c)
                else p.edit().putString("state",if(e.status==403)"Controleer klok of toegang" else "Synchronisatie mislukt").apply()
            }
            if(e.status>=500&&runAttemptCount<3)Result.retry() else Result.success()
        }catch(e:java.util.concurrent.CancellationException){throw e}
        catch(e:Exception){
            p.edit().putString("state","Offline · laatste gegevens").apply()
            if(runAttemptCount<3)Result.retry() else Result.success()
        }
        CalvoraWidget().updateAll(c)
        result
    }
}
internal fun withLastKnown(data:JSONObject,previous:JSONObject?):JSONObject {
    if(previous==null||data.optBoolean("hideAmounts")||previous.optBoolean("hideAmounts"))return data
    val old=metrics(previous).associateBy{it.optString("id")}
    val items=data.getJSONArray("items")
    for(i in 0 until items.length()){
        val item=items.getJSONObject(i)
        if(!item.optBoolean("sourceError"))continue
        val cached=old[item.optString("id")]?:continue
        if(cached.optString("value")=="Niet beschikbaar")continue
        val retained=JSONObject(cached.toString())
        retained.put("asOf",cached.optString("asOf").ifBlank{previous.optString("generatedAt")})
        retained.put("detail","Bron onbereikbaar · "+cached.optString("detail").removePrefix("Bron onbereikbaar · "))
        items.put(i,retained)
    }
    return data
}
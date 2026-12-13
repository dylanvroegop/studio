package nl.calvora.widgets

import android.appwidget.AppWidgetHost
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.net.ConnectivityManager
import androidx.glance.appwidget.updateAll
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.work.WorkManager
import androidx.work.testing.TestListenableWorkerBuilder
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DeviceTest {
    private val context:Context get()=InstrumentationRegistry.getInstrumentation().targetContext
    private fun data()=JSONObject("""{"generatedAt":"2026-11-01T15:00:00Z","items":[{"id":"savings","value":"test","title":"Spaarrekening","path":"/personal-finance/widgets"},{"id":"hoursToday","value":"1u","title":"Uren","path":"/urenregistratie"}]}""")
    @Test fun multipleWidgets(){
        Local.save(context,data())
        val host=AppWidgetHost(context,173)
        val manager=AppWidgetManager.getInstance(context)
        val provider=ComponentName(context,CalvoraReceiver::class.java)
        val first=host.allocateAppWidgetId()
        val second=host.allocateAppWidgetId()
        try {
            assertTrue(manager.bindAppWidgetIdIfAllowed(first,provider))
            assertTrue(manager.bindAppWidgetIdIfAllowed(second,provider))
            prefs(context).edit().putString("item-$first","savings").putString("item-$second","hoursToday").commit()
            runBlocking { CalvoraWidget().updateAll(context) }
            assertEquals("savings",selection(context,first))
            assertEquals("hoursToday",selection(context,second))
            assertTrue(manager.getAppWidgetIds(provider).toSet().containsAll(listOf(first,second)))
        }finally{host.deleteHost()}
    }
    @Test fun offlineAndPrepareReboot(){
        assertNull(context.getSystemService(ConnectivityManager::class.java).activeNetwork)
        Local.publicKey()
        Local.save(context,data())
        val p=prefs(context)
        p.edit().putString("id","test-device").putString("before-reboot",Local.publicKey()).commit()
        val worker=TestListenableWorkerBuilder<SyncWorker>(context).build()
        runBlocking { worker.doWork() }
        assertTrue(p.getString("state","")!!.startsWith("Offline"))
        assertEquals("test",metrics(Local.read(context)).first().getString("value"))
        p.edit().remove("id").commit()
        Schedule.periodic(context)
        Schedule.periodic(context)
        assertEquals(1,WorkManager.getInstance(context).getWorkInfosForUniqueWork("widget-periodic").get().size)
    }
    @Test fun afterReboot(){
        assertEquals(prefs(context).getString("before-reboot","missing"),Local.publicKey())
        assertEquals("test",metrics(Local.read(context)).first().getString("value"))
        assertEquals(1,WorkManager.getInstance(context).getWorkInfosForUniqueWork("widget-periodic").get().size)
        Local.disconnect(context)
        assertNull(Local.read(context))
    }
}
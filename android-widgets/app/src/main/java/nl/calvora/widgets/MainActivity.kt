package nl.calvora.widgets

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.widget.*
import androidx.glance.appwidget.updateAll
import kotlinx.coroutines.*
import org.json.JSONArray
import java.net.URL
import javax.net.ssl.HttpsURLConnection

open class Screen:Activity(){
    protected lateinit var body:LinearLayout
    protected val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
    override fun onCreate(savedInstanceState:Bundle?){super.onCreate(savedInstanceState)
        val scroll=ScrollView(this)
        body=LinearLayout(this).apply {orientation=LinearLayout.VERTICAL;setPadding(32,32,32,32)}
        if(android.os.Build.VERSION.SDK_INT>=30)scroll.setOnApplyWindowInsetsListener { view,ins ->
            val bars=ins.getInsets(android.view.WindowInsets.Type.systemBars());view.setPadding(bars.left,bars.top,bars.right,bars.bottom);ins }
        scroll.addView(body);setContentView(scroll)
    }
    protected fun label(s:String,size:Float=16f)=TextView(this).apply{text=s;textSize=size;setTextColor(Color.WHITE);body.addView(this)}
    protected fun button(s:String,act:()->Unit)=Button(this).apply{text=s;isAllCaps=false;setOnClickListener{act()};body.addView(this)}
    override fun onDestroy(){scope.cancel();super.onDestroy()}
}
class MainActivity:Screen(),SharedPreferences.OnSharedPreferenceChangeListener{
    private lateinit var state:TextView
    private lateinit var pairBox:LinearLayout
    private lateinit var code:EditText
    private lateinit var go:Button
    override fun onCreate(savedInstanceState:Bundle?){super.onCreate(savedInstanceState)
        label("Calvora Widgets",30f);state=label("")
        button("Widgetbeheer in Calvora"){startActivity(link(SETTINGS))}
        pairBox=LinearLayout(this).apply{orientation=LinearLayout.VERTICAL;body.addView(this)}
        code=EditText(this).apply{hint="Eenmalige koppelcode";isSingleLine=true;pairBox.addView(this)}
        go=Button(this).apply{text="Koppelen";pairBox.addView(this);setOnClickListener{connect()}}
        button("Nu synchroniseren"){Schedule.now(this)}
        val hide=Switch(this).apply{text="Bedragen op dit toestel verbergen";isChecked=prefs(this@MainActivity).getBoolean("private",false)}
        body.addView(hide);hide.setOnCheckedChangeListener{_,value->prefs(this).edit().putBoolean("private",value).apply();scope.launch{CalvoraWidget().updateAll(this@MainActivity)}}
        label("Widget toevoegen",20f);label("Houd je startscherm ingedrukt, kies Widgets → Calvora Widgets en selecteer het gegeven. Sleep de randen om het formaat te wijzigen.")
        button("Controleer op updates"){checkUpdate()}.tag="update"
        refresh()
        showKnownUpdate()
        if(System.currentTimeMillis()-prefs(this).getLong("updateCheck",0)>86400000)checkUpdate()
    }
    private fun connect(){val entered=code.text.toString();go.isEnabled=false
        scope.launch{try{withContext(Dispatchers.IO){pair(this@MainActivity,entered)};code.setText("");refresh();Schedule.now(this@MainActivity)}
            catch(e:HttpError){state.text=if(e.status==401)"Koppelcode verlopen of gebruikt." else "Koppelen mislukt."}
            catch(e:Exception){state.text="Koppelen mislukt. Controleer je verbinding."}finally{go.isEnabled=true}}
    }
    private fun refresh(){
        val linked=prefs(this).contains("id");pairBox.visibility=if(linked)View.GONE else View.VISIBLE
        state.text=if(linked)listOf("Gekoppeld",stampLabel(Local.read(this)?.optString("generatedAt").orEmpty()),prefs(this).getString("state","")).filter{!it.isNullOrBlank()}.joinToString(" · ")
            else "Maak in Personal → Widgets een koppelcode aan en plak deze hieronder."
    }
    private fun showKnownUpdate():Boolean {
        val version=prefs(this).getInt("releaseVersion",0)
        if(version<=BuildConfig.VERSION_CODE)return false
        val b=body.findViewWithTag<Button>("update")?:return false
        b.text="Update 1.$version downloaden"
        b.setOnClickListener{startActivity(Intent(Intent.ACTION_VIEW,Uri.parse("$RELEASES/tag/widgets-$version")))}
        return true
    }
    private fun checkUpdate(){scope.launch{
        val b=body.findViewWithTag<Button>("update")?:return@launch
        try{val newer=withContext(Dispatchers.IO){
            val conn=URL("https://api.github.com/repos/dylanvroegop/studio/releases?per_page=30").openConnection() as HttpsURLConnection
            try{conn.connectTimeout=8000;conn.readTimeout=12000
                val arr=JSONArray(conn.inputStream.bufferedReader().use{it.readText()})
                (0 until arr.length()).map{arr.getJSONObject(it)}.filter{!it.optBoolean("prerelease")&&!it.optBoolean("draft")}.map{it.optString("tag_name")}.mapNotNull{Regex("widgets-(\\d+)").matchEntire(it)?.groupValues?.get(1)?.toIntOrNull()}.maxOrNull()
            }finally{conn.disconnect()}}
            prefs(this@MainActivity).edit().putLong("updateCheck",System.currentTimeMillis()).putInt("releaseVersion",newer?:0).apply()
            if(newer!=null&&newer>BuildConfig.VERSION_CODE){b.text="Update 1.$newer downloaden";b.setOnClickListener{startActivity(Intent(Intent.ACTION_VIEW,Uri.parse("$RELEASES/tag/widgets-$newer")))}}
            else b.text=if(newer==null)"Nog geen openbare release" else "Laatste versie geïnstalleerd"
        }catch(e:Exception){b.text="Updatecontrole opnieuw proberen"}}}
    override fun onStart(){super.onStart();prefs(this).registerOnSharedPreferenceChangeListener(this);Schedule.periodic(this);Schedule.now(this)}
    override fun onStop(){prefs(this).unregisterOnSharedPreferenceChangeListener(this);super.onStop()}
    override fun onSharedPreferenceChanged(p:SharedPreferences?,key:String?){if(key in listOf("cache","id","state"))refresh()}
}
class ConfigureActivity:Screen(){
    override fun onCreate(savedInstanceState:Bundle?){super.onCreate(savedInstanceState)
        val id=intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,AppWidgetManager.INVALID_APPWIDGET_ID)
        setResult(RESULT_CANCELED);if(id==AppWidgetManager.INVALID_APPWIDGET_ID){finish();return}
        label("Kies een widget",26f)
        val options=listOf("default" to "Standaard uit Calvora","overview" to "Overzicht")+metrics(Local.read(this)).map{it.getString("id") to it.getString("title")}
        options.forEach{(key,title)->button(title){
            prefs(this).edit().putString("item-$id",key).commit();Schedule.periodic(this);Schedule.now(this)
            scope.launch{CalvoraWidget().updateAll(this@ConfigureActivity);setResult(RESULT_OK,Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,id));finish()}
        }}
    }
}
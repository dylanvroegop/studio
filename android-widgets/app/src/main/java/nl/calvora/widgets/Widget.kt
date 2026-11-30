package nl.calvora.widgets

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.net.Uri
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.*
import androidx.glance.action.ActionParameters
import androidx.glance.action.clickable
import androidx.glance.appwidget.*
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.layout.*
import androidx.glance.text.*
import androidx.glance.unit.ColorProvider
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

internal fun metrics(data:JSONObject?):List<JSONObject>{
    val items=data?.optJSONArray("items")?:return emptyList()
    return (0 until items.length()).mapNotNull { items.optJSONObject(it) }
}
internal fun link(path:String):Intent {
    val safe=if(path.startsWith("/")&&!path.startsWith("//"))path else SETTINGS
    return Intent(Intent.ACTION_VIEW,Uri.parse(ORIGIN+safe)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
}
internal fun stampLabel(raw:String):String {
    val stamp=runCatching{Instant.parse(raw)}.getOrNull()?:return raw.take(10)
    return DateTimeFormatter.ofPattern("dd-MM HH:mm").withZone(ZoneId.of("Europe/Amsterdam")).format(stamp)
}
internal fun stale(at:String,now:Long):Boolean=runCatching {
    val stamp=if(at.length==10) at+"T23:59:59Z" else at
    now-Instant.parse(stamp).toEpochMilli()>45*60000L
}.getOrDefault(true)
internal fun selection(c:Context,id:Int)=prefs(c).getString("item-$id","default")?:"default"
class CalvoraReceiver:GlanceAppWidgetReceiver(){
    override val glanceAppWidget:GlanceAppWidget=CalvoraWidget()
    override fun onEnabled(context:Context){super.onEnabled(context);Schedule.periodic(context);Schedule.now(context)}
    override fun onDeleted(context:Context,appWidgetIds:IntArray){
        super.onDeleted(context,appWidgetIds)
        prefs(context).edit().apply { appWidgetIds.forEach { remove("item-$it") } }.apply()
    }
}
class RefreshAction:ActionCallback{
    override suspend fun onAction(context:Context,glanceId:GlanceId,parameters:ActionParameters){Schedule.now(context)}
}
internal enum class Layout { Compact,Wide,Tall,Large }
internal fun widgetLayout(width:Float,height:Float)=when {
    height>=132&&width>=235->Layout.Large
    height>=115->Layout.Tall
    width>=235->Layout.Wide
    else->Layout.Compact
}
class CalvoraWidget:GlanceAppWidget(){
    override val sizeMode=SizeMode.Responsive(setOf(DpSize(100.dp,42.dp),DpSize(235.dp,50.dp),DpSize(110.dp,115.dp),DpSize(235.dp,132.dp),DpSize(270.dp,215.dp)))
    override suspend fun provideGlance(context:Context,id:GlanceId){
        val hostId=GlanceAppWidgetManager(context).getAppWidgetId(id)
        provideContent {
            val data=Local.read(context)
            val all=metrics(data)
            val configured=selection(context,hostId)
            val selected=if(configured=="default") data?.optString("defaultMetric","savings") else configured
            val overview=selected=="overview"
            val m=all.find { it.optString("id")==if(overview)"savings" else selected }
            val layout=widgetLayout(LocalSize.current.width.value,LocalSize.current.height.value)
            val tall=layout==Layout.Tall||layout==Layout.Large
            val hide=prefs(context).getBoolean("private",false)
            val hidden=m?.optBoolean("financial")==true&&hide
            val at=m?.optString("asOf")?.takeIf{it.isNotBlank()&&it!="null"}?:data?.optString("generatedAt").orEmpty()
            val state=prefs(context).getString("state","").orEmpty()
            val old=at.isNotBlank()&&stale(at,System.currentTimeMillis())
            val open=if(data==null)Intent(context,MainActivity::class.java) else link(m?.optString("path")?:SETTINGS)
            Column(GlanceModifier.fillMaxSize().background(ImageProvider(R.drawable.widget_bg)).clickable(actionStartActivity(open)).padding(horizontal=8.dp,vertical=2.dp)){
                Row(GlanceModifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
                    val title=if(overview)"Overzicht" else m?.optString("title")?:"Calvora"
                    val badge=if(old||state.startsWith("Offline"))" · oud" else ""
                    val origin=if(!tall&&m?.optString("id")=="savings")" · "+m.optString("detail").substringBefore(" · ") else ""
                    Text(title+origin+badge,GlanceModifier.defaultWeight(),style=style(11,Color.LightGray),maxLines=1)
                    Text("↻",GlanceModifier.clickable(actionRunCallback<RefreshAction>()).padding(horizontal=6.dp),style=style(17,Color(0xffff555c)),maxLines=1)
                }
                val value=if(hidden)"••••" else m?.optString("value")?:if(data==null)"Koppel Calvora" else "Kies widget"
                Text(value,style=style(if(layout==Layout.Compact)16 else 23,Color.White,true),maxLines=if(tall)2 else 1)
                val status=if(state.isNotBlank())state else if(old)"Verouderd" else ""
                val detail=if(hidden)"Bedragen verborgen" else m?.optString("detail").orEmpty()
                Text(listOf(status,detail,stampLabel(at)).filter{it.isNotBlank()}.joinToString(" · "),style=style(10,if(old) Color(0xffff9999) else Color.LightGray),maxLines=if(tall)2 else 1)
                if(tall&&!hidden&&m?.has("progress")==true) {
                    LinearProgressIndicator(progress=m.optDouble("progress",0.0).toFloat().coerceIn(0f,1f),modifier=GlanceModifier.fillMaxWidth(),
                        color=ColorProvider(Color(0xffed353d)),backgroundColor=ColorProvider(Color.DarkGray))
                }
                val trend=m?.optJSONArray("trend")
                if(tall&&!hidden&&trend!=null&&trend.length()>1) {
                    Image(ImageProvider(sparkline((0 until trend.length()).map{trend.getDouble(it)})),"Historische trend",GlanceModifier.fillMaxWidth().height(24.dp))
                }
                if(overview&&tall)all.filter{it.optString("id") in listOf("checking","available","revenue","profit","hoursToday","job")}.take(if(LocalSize.current.height>=215.dp)6 else 3).forEach {
                    Text(it.optString("title")+"   "+if(hide&&it.optBoolean("financial"))"••••" else it.optString("value"),
                        GlanceModifier.clickable(actionStartActivity(link(it.optString("path")))),style=style(12,Color.White),maxLines=1)
                }
            }
        }
    }
    private fun style(size:Int,color:Color,bold:Boolean=false)=TextStyle(color=ColorProvider(color),fontSize=size.sp,fontWeight=if(bold)FontWeight.Bold else FontWeight.Normal)
    private fun sparkline(points:List<Double>):Bitmap {
        val bitmap=Bitmap.createBitmap(300,48,Bitmap.Config.ARGB_8888)
        val canvas=Canvas(bitmap)
        val low=points.min()
        val span=(points.max()-low).coerceAtLeast(0.01)
        val p=Paint(Paint.ANTI_ALIAS_FLAG).apply {color=if(points.last()>=points.first())0xff48c784.toInt() else 0xffee4545.toInt();strokeWidth=4f}
        fun y(v:Double)=(44-40*(v-low)/span).toFloat()
        for(i in 1 until points.size)canvas.drawLine(2+296f*(i-1)/(points.size-1),y(points[i-1]),2+296f*i/(points.size-1),y(points[i]),p)
        return bitmap
    }
}
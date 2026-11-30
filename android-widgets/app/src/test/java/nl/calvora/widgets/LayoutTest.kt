package nl.calvora.widgets
import org.junit.Assert.*
import org.junit.Test
import java.time.Instant

class LayoutTest {
    @Test fun foldWidgetSizes() {
        assertEquals(Layout.Compact,widgetLayout(110f,55f))
        assertEquals(Layout.Tall,widgetLayout(110f,130f))
        assertEquals(Layout.Wide,widgetLayout(240f,55f))
        assertEquals(Layout.Large,widgetLayout(240f,140f))
        assertEquals(Layout.Large,widgetLayout(670f,290f))
    }
    @Test fun cachedDataAge() {
        val now=Instant.parse("2026-11-29T16:00:00Z").toEpochMilli()
        assertTrue(stale("2026-11-29T15:00:00Z",now))
        assertFalse(stale("2026-11-29T15:45:00Z",now))
        assertTrue(stale("ongeldig",now))
    }
}
package com.smarthome

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class SmartHomeKotlinEngineTest {
    @Test
    fun `detects unoccupied active lights and computes INR forecast`() {
        val response = SmartHomeKotlinEngine.analyze(
            AnalyzeRequest(
                profile = ProfileInput(electricity_rate_per_kwh = 7.5, currency_symbol = "₹"),
                rooms = listOf(
                    RoomInput(id = "r1", name = "Kitchen", occupancy = false),
                    RoomInput(id = "r2", name = "Hall", occupancy = true)
                ),
                devices = listOf(
                    DeviceInput(id = "d1", room_id = "r1", name = "Kitchen Light", type = "light", is_on = true, live_watts = 18.0),
                    DeviceInput(id = "d2", room_id = "r2", name = "Hall AC", type = "ac", is_on = true, live_watts = 1450.0)
                )
            )
        )

        assertEquals("kotlin-ktor", response.engine)
        assertEquals("Moderate", response.peakRiskLevel)
        assertEquals("₹", response.currencySymbol)
        assertTrue(response.projectedMonthlyInr > 0.0)
        assertEquals("C", response.roomGrades.first { it.roomId == "r1" }.grade)
    }
}

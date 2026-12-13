package com.smarthome

import kotlinx.serialization.Serializable
import kotlin.math.roundToInt

@Serializable
data class RoomInput(
    val id: String,
    val name: String,
    val occupancy: Boolean = false,
    val ambient_temp_c: Double = 24.0
)

@Serializable
data class DeviceInput(
    val id: String,
    val room_id: String,
    val name: String,
    val type: String,
    val is_on: Boolean = false,
    val live_watts: Double = 0.0
)

@Serializable
data class ProfileInput(
    val electricity_rate_per_kwh: Double = 7.5,
    val currency_symbol: String = "₹",
    val eco_mode: Boolean = false,
    val away_mode: Boolean = false
)

@Serializable
data class AnalyzeRequest(
    val profile: ProfileInput = ProfileInput(),
    val rooms: List<RoomInput> = emptyList(),
    val devices: List<DeviceInput> = emptyList()
)

@Serializable
data class RoomEfficiency(
    val roomId: String,
    val roomName: String,
    val activeDevices: Int,
    val liveWatts: Double,
    val grade: String,
    val statusNote: String
)

@Serializable
data class AnalyzeResponse(
    val engine: String,
    val totalLiveWatts: Double,
    val peakRiskLevel: String,
    val projectedDailyKwh: Double,
    val projectedMonthlyInr: Double,
    val currencySymbol: String,
    val roomGrades: List<RoomEfficiency>,
    val recommendations: List<String>
)

object SmartHomeKotlinEngine {
    fun analyze(req: AnalyzeRequest): AnalyzeResponse {
        val roomsById = req.rooms.associateBy { it.id }
        val totalWatts = req.devices.sumOf { it.live_watts }
        val rate = req.profile.electricity_rate_per_kwh
        val currency = req.profile.currency_symbol.ifBlank { "₹" }

        // Estimate realistic daily kWh assuming weighted duty factor across active devices
        val projectedDailyKwh = ((totalWatts / 1000.0) * 10.5 * 100.0).roundToInt() / 100.0
        val projectedMonthlyInr = (projectedDailyKwh * 30.0 * rate * 100.0).roundToInt() / 100.0

        val peakRiskLevel = when {
            totalWatts >= 2200.0 -> "High"
            totalWatts >= 1100.0 -> "Moderate"
            else -> "Low"
        }

        val roomGrades = req.rooms.map { room ->
            val roomDevices = req.devices.filter { it.room_id == room.id }
            val active = roomDevices.count { it.is_on }
            val watts = (roomDevices.sumOf { it.live_watts } * 10.0).roundToInt() / 10.0
            val idleLights = roomDevices.count { it.type == "light" && it.is_on && !room.occupancy }

            val grade = when {
                idleLights > 0 -> "C"
                watts > 1300.0 && !req.profile.eco_mode -> "B"
                watts > 200.0 -> "A"
                else -> "A+"
            }

            val note = when {
                idleLights > 0 -> "$idleLights light(s) ON while unoccupied"
                watts == 0.0 -> "Zero phantom draw"
                else -> "$active active • ${watts}W load"
            }

            RoomEfficiency(
                roomId = room.id,
                roomName = room.name,
                activeDevices = active,
                liveWatts = watts,
                grade = grade,
                statusNote = note
            )
        }

        val recs = mutableListOf<String>()
        val unoccupiedOn = req.devices.filter { dev ->
            val r = roomsById[dev.room_id]
            dev.is_on && dev.type != "door" && r != null && !r.occupancy
        }
        if (unoccupiedOn.isNotEmpty()) {
            val savedWatts = unoccupiedOn.sumOf { it.live_watts }.roundToInt()
            recs.add("Switch off ${unoccupiedOn.size} device(s) in unoccupied rooms to immediately cut ${savedWatts}W.")
        }
        if (totalWatts >= 1400.0 && !req.profile.eco_mode) {
            recs.add("High cooling load (${totalWatts.roundToInt()}W) detected — enable Eco Mode to reduce monthly bill by ~18%.")
        }
        if (recs.isEmpty()) {
            recs.add("All rooms are operating within optimal Kotlin power-efficiency thresholds.")
        }

        return AnalyzeResponse(
            engine = "kotlin-ktor",
            totalLiveWatts = (totalWatts * 10.0).roundToInt() / 10.0,
            peakRiskLevel = peakRiskLevel,
            projectedDailyKwh = projectedDailyKwh,
            projectedMonthlyInr = projectedMonthlyInr,
            currencySymbol = currency,
            roomGrades = roomGrades,
            recommendations = recs
        )
    }
}

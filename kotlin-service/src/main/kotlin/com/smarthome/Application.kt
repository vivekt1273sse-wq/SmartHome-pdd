package com.smarthome

import io.ktor.http.*
import io.ktor.serialization.kotlinx.json.*
import io.ktor.server.application.*
import io.ktor.server.engine.*
import io.ktor.server.netty.*
import io.ktor.server.plugins.contentnegotiation.*
import io.ktor.server.plugins.cors.routing.*
import io.ktor.server.request.*
import io.ktor.server.response.*
import io.ktor.server.routing.*
import kotlinx.serialization.json.Json

fun main() {
    val port = System.getenv("KOTLIN_PORT")?.toIntOrNull() ?: 8081
    embeddedServer(Netty, port = port, host = "127.0.0.1") {
        configureSmartHomeModule()
    }.start(wait = true)
}

fun Application.configureSmartHomeModule() {
    install(CORS) {
        anyHost()
        allowHeader(HttpHeaders.ContentType)
    }
    install(ContentNegotiation) {
        json(Json { ignoreUnknownKeys = true; prettyPrint = false })
    }

    routing {
        get("/health") {
            call.respond(
                mapOf(
                    "status" to "ok",
                    "service" to "smarthome-kotlin-service",
                    "runtime" to "Kotlin/JVM Ktor"
                )
            )
        }

        post("/api/kotlin/analyze") {
            val req = call.receive<AnalyzeRequest>()
            call.respond(HttpStatusCode.OK, SmartHomeKotlinEngine.analyze(req))
        }
    }
}

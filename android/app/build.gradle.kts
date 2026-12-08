// Herzfaro für Android: dieselbe Web-App wie auf herzfaro.kilforge.de (Ordner ../app), als Dateien in der App,
// plus natives Bluetooth und ein Dienst, der die Verbindung bei ausgeschaltetem Bildschirm hält. Keine Internet-Berechtigung.
plugins {
    id("com.android.application")
}

android {
    namespace = "de.kilforge.herzfaro"
    compileSdk = 36

    defaultConfig {
        applicationId = "de.kilforge.herzfaro"
        minSdk = 26
        targetSdk = 36
        versionCode = 4
        versionName = "0.7"
        // Nur die APK zum Herunterladen von kilforge.de (tools/apk/bauen.sh: -PherzfaroDownload=ja) zeigt in „Mehr“ den Knopf
        // „Nach Update suchen“ (öffnet die Download-Seite im Browser – die App selbst bleibt ohne Internet, Nutzer #33 a).
        // Die F-Droid-Fassung baut ohne – dort aktualisiert F-Droid.
        buildConfigField("boolean", "UPDATE_SEITE", if (project.findProperty("herzfaroDownload") == "ja") "true" else "false")
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("generated/herzfaro-web"))
}

// Die Web-App wird bei jedem Bau frisch aus ../app übernommen – es gibt nur eine Quelle.
val webAppKopieren by tasks.registering(Sync::class) {
    from(rootProject.file("../app"))
    exclude("package.json", "package-lock.json")   // nur für Node-Tests am Rechner, nicht für die App
    into(layout.buildDirectory.dir("generated/herzfaro-web/www"))
}
tasks.named("preBuild") { dependsOn(webAppKopieren) }

// Tests der Verbindungslogik ohne Gerät (src/test): ./gradlew :app:testDebugUnitTest
dependencies {
    testImplementation("junit:junit:4.13.2")
}

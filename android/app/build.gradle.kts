import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

fun properties(path: String) = Properties().apply {
    rootProject.file(path).takeIf { it.exists() }?.inputStream()?.use(::load)
}

// Stesso indirizzo e stessa variabile delle versioni desktop: ambiente oppure .env nella cartella principale.
val apiUrl: String = providers.environmentVariable("VITE_API_URL").orNull ?: properties("../.env").getProperty("VITE_API_URL", "")
val signing = properties("signing/keystore.properties")

android {
    namespace = "com.youtubemanager.android"
    compileSdk { version = release(37) { minorApiLevel = 2 } }
    defaultConfig {
        applicationId = "com.youtubemanager.android"
        minSdk = 26
        targetSdk = 36
        versionCode = 2
        versionName = "1.2.0"
    }
    signingConfigs {
        if (!signing.isEmpty) create("release") {
            storeFile = rootProject.file("signing/" + signing.getProperty("storeFile"))
            storePassword = signing.getProperty("storePassword")
            keyAlias = signing.getProperty("keyAlias")
            keyPassword = signing.getProperty("keyPassword")
        }
    }
    buildTypes {
        debug {
            applicationIdSuffix = ".demo"
            // Backend dimostrativo del computer: npm run demo, poi adb reverse tcp:8787 tcp:8787
            buildConfigField("String", "API_URL", "\"http://localhost:8787/api\"")
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.findByName("release")
            buildConfigField("String", "API_URL", "\"$apiUrl\"")
        }
    }
    buildFeatures { compose = true; buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    // L'app è solo in italiano.
    androidResources { localeFilters += "it" }
}

tasks.matching { it.name == "preReleaseBuild" }.configureEach {
    val url = apiUrl
    val signed = !signing.isEmpty
    doFirst {
        check(url.startsWith("https://")) { "Imposta VITE_API_URL con l'indirizzo https del backend." }
        check(signed) { "Manca signing/keystore.properties: vedi README, sezione Android." }
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.13.1")
    implementation("androidx.core:core-ktx:1.20.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.11.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.11.1")
    implementation("com.squareup.okhttp3:okhttp:5.5.1")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    implementation("io.coil-kt.coil3:coil-compose:3.7.0")
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.7.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("com.squareup.okhttp3:mockwebserver3:5.5.1")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.11.0")
}

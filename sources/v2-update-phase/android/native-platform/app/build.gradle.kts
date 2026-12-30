import java.io.File
import java.util.Properties
import java.net.URI

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
    id("com.google.devtools.ksp")
}

val versionPropertiesFile = rootProject.file("../rep-release-version.properties")
val versionProperties = Properties().apply {
    if (versionPropertiesFile.isFile) versionPropertiesFile.inputStream().use(::load)
}
val representativeVersionCode = (versionProperties.getProperty("versionCode") ?: "0").trim().toIntOrNull()
    ?: throw GradleException("android/version.properties must define a valid versionCode.")
val representativeVersionName = (versionProperties.getProperty("versionName") ?: "").trim()
val updateApiOrigin = providers.gradleProperty("madarUpdateApiOrigin").orNull ?: "https://update-test.invalid"
val updateApiUri = URI(updateApiOrigin)
require(updateApiUri.scheme == "https" && updateApiUri.host != null &&
    !updateApiUri.host.endsWith(".ts.net") && updateApiUri.userInfo == null &&
    updateApiUri.path.isNullOrEmpty() && updateApiUri.query == null && updateApiUri.fragment == null) {
    "An independent HTTPS update origin is required."
}
if (representativeVersionCode < 1 || representativeVersionName.isBlank()) {
    throw GradleException("android/version.properties must define a positive versionCode and versionName.")
}

val releaseRequested = gradle.startParameter.taskNames.any { it.contains("release", ignoreCase = true) }
val signingFile = System.getenv("MADAR_UPDATE_KEYSTORE")
val signingStorePassword = System.getenv("MADAR_UPDATE_STORE_PASSWORD")
val signingAlias = System.getenv("MADAR_UPDATE_KEY_ALIAS")
val signingKeyPassword = System.getenv("MADAR_UPDATE_KEY_PASSWORD")
if (releaseRequested) {
    require(updateApiUri.host != "localhost" && !updateApiUri.host.matches(Regex("[0-9.]+")) && !updateApiUri.host.endsWith(".invalid")) { "Approved update origin required." }
    require(!signingFile.isNullOrBlank() && File(signingFile).isAbsolute &&
        File(signingFile).isFile && !signingStorePassword.isNullOrBlank() &&
        !signingAlias.isNullOrBlank() && !signingKeyPassword.isNullOrBlank()) { "Independent release signing configuration required." }
}

android {
    namespace = "com.madar.rep.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.madar.update.rep"
        minSdk = 24
        targetSdk = 34
        versionCode = representativeVersionCode
        versionName = representativeVersionName
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        buildConfigField(
            "String",
            "REP_SERVER_URL",
            "\"" + updateApiOrigin + "\""
        )
        buildConfigField("boolean", "UPDATE_PHASE_ISOLATED", "true")
        manifestPlaceholders["updateApiOrigin"] = updateApiOrigin
    }

    signingConfigs {
        if (!signingFile.isNullOrBlank() && !signingStorePassword.isNullOrBlank() &&
            !signingAlias.isNullOrBlank() && !signingKeyPassword.isNullOrBlank()) {
            create("updateRelease") {
                storeFile = File(signingFile)
                storePassword = signingStorePassword
                keyAlias = signingAlias
                keyPassword = signingKeyPassword
            }
        }
    }
    buildTypes {
        release {
            signingConfig = signingConfigs.findByName("updateRelease")
        }
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
        create("verification") {
            initWith(getByName("release"))
            applicationIdSuffix = ".verification"
            signingConfig = signingConfigs.getByName("debug")
            matchingFallbacks += listOf("release")
        }
        create("updateTest") {
            initWith(getByName("debug"))
            applicationIdSuffix = ".test"
            versionNameSuffix = "-test"
            matchingFallbacks += listOf("debug")
            buildConfigField("String", "REP_SERVER_URL", "\"" + updateApiOrigin + "\"")
            buildConfigField("boolean", "UPDATE_PHASE_ISOLATED", "true")
        }

    }

    testBuildType = "verification"

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources.excludes += setOf(
            "/META-INF/{AL2.0,LGPL2.1}",
            "/META-INF/DEPENDENCIES",
            "/META-INF/LICENSE*",
            "/META-INF/NOTICE*"
        )
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }

    sourceSets {
        getByName("androidTest").assets.srcDir("$projectDir/schemas")
    }
}

androidComponents {
    beforeVariants(selector().all()) { variant ->
        if (variant.buildType !in setOf("updateTest","verification","release")) variant.enable = false
    }
}

ksp {
    arg("room.schemaLocation", "$projectDir/schemas")
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.06.01"))
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.9.1")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.9.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.1")
    implementation("androidx.navigation:navigation-compose:2.9.0")

    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    debugImplementation("androidx.compose.ui:ui-tooling")

    implementation("androidx.room:room-runtime:2.7.2")
    implementation("androidx.room:room-ktx:2.7.2")
    ksp("androidx.room:room-compiler:2.7.2")

    implementation("com.google.android.gms:play-services-location:21.3.0")
    implementation("com.google.android.gms:play-services-base:18.5.0")
    implementation("androidx.work:work-runtime-ktx:2.10.2")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.8.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")

    implementation("androidx.camera:camera-core:1.4.2")
    implementation("androidx.camera:camera-camera2:1.4.2")
    implementation("androidx.camera:camera-lifecycle:1.4.2")
    implementation("androidx.camera:camera-view:1.4.2")
    implementation("androidx.exifinterface:exifinterface:1.4.1")
    implementation("androidx.biometric:biometric:1.1.0")
    implementation("androidx.fragment:fragment-ktx:1.8.8")
    implementation("androidx.webkit:webkit:1.13.0")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test:core:1.6.1")
    androidTestImplementation("androidx.room:room-testing:2.7.2")
    androidTestImplementation("androidx.sqlite:sqlite-framework:2.5.1")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.10.2")
}

gradle.taskGraph.whenReady {
    if (allTasks.any { it.project == project && it.name.contains("Release", ignoreCase = true) }) {
        require(!updateApiUri.host.endsWith(".invalid") && !updateApiUri.host.endsWith(".ts.net") &&
            updateApiUri.host != "localhost") { "Approved update origin required." }
        require(updateApiUri.host != "localhost" && !updateApiUri.host.endsWith(".invalid") &&
            !updateApiUri.host.endsWith(".ts.net")) { "Approved update origin required." }
        require(!signingFile.isNullOrBlank() && File(signingFile).isAbsolute && File(signingFile).isFile &&
            !File(signingFile).canonicalFile.toPath().startsWith(rootProject.projectDir.parentFile.parentFile.parentFile.canonicalFile.toPath()) &&
            !signingStorePassword.isNullOrBlank() && !signingAlias.isNullOrBlank() && !signingKeyPassword.isNullOrBlank()) {
            "Independent release signing configuration required."
        }
    }
}

import java.io.File
import java.util.Properties
import java.net.URI

plugins { id("com.android.application") }

val versions = Properties().apply { rootProject.file("../manager-release-version.properties").inputStream().use(::load) }
val origin = providers.gradleProperty("madarUpdateWebOrigin").orNull.orEmpty()
if (origin.isNotEmpty()) {
    val uri = URI(origin)
    require(uri.scheme == "https" && uri.host != null && !uri.host.endsWith(".ts.net") && uri.userInfo == null &&
        uri.path.isNullOrEmpty() && uri.query == null && uri.fragment == null) { "An exact HTTPS update origin is required." }
}

val releaseRequested = gradle.startParameter.taskNames.any { it.contains("release", ignoreCase = true) }
val signingFile = System.getenv("MADAR_UPDATE_KEYSTORE")
val signingStorePassword = System.getenv("MADAR_UPDATE_STORE_PASSWORD")
val signingAlias = System.getenv("MADAR_UPDATE_KEY_ALIAS")
val signingKeyPassword = System.getenv("MADAR_UPDATE_KEY_PASSWORD")
if (releaseRequested) {
    require(origin.isNotEmpty() && !URI(origin).host.endsWith(".invalid")) { "Approved update web origin required." }
    require(!signingFile.isNullOrBlank() && File(signingFile).isAbsolute &&
        File(signingFile).isFile && !signingStorePassword.isNullOrBlank() &&
        !signingAlias.isNullOrBlank() && !signingKeyPassword.isNullOrBlank()) { "Independent signing configuration required." }
}

android {
    namespace = "com.madar.system.update"
    compileSdk = 36
    defaultConfig {
        manifestPlaceholders["updateApiOrigin"] = origin
        applicationId = "com.madar.update.admin"
        minSdk = 24
        targetSdk = 34
        versionCode = versions.getProperty("versionCode").toInt()
        versionName = versions.getProperty("versionName")
        buildConfigField("String", "UPDATE_WEB_ORIGIN", "\"" + origin + "\"")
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
        release { signingConfig = signingConfigs.findByName("updateRelease") }
        create("verification") {
            initWith(getByName("release"))
            applicationIdSuffix = ".verification"
            signingConfig = signingConfigs.getByName("debug")
        }
        debug {
            applicationIdSuffix = ".test"
            versionNameSuffix = "-test"
        }
    }
    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}


androidComponents { beforeVariants(selector().withBuildType("debug")) { it.enable = false } }

gradle.taskGraph.whenReady {
    if (allTasks.any { it.project == project && it.name.contains("Release", ignoreCase = true) }) {
        require(origin.isNotEmpty() && !URI(origin).host.endsWith(".invalid") &&
            !URI(origin).host.endsWith(".ts.net") && URI(origin).host != "localhost") { "Approved update web origin required." }
        require(origin.isNotEmpty() && !URI(origin).host.endsWith(".invalid") &&
            !URI(origin).host.endsWith(".ts.net") && URI(origin).host != "localhost") { "Approved update web origin required." }
        require(!signingFile.isNullOrBlank() && File(signingFile).isAbsolute && File(signingFile).isFile &&
            !File(signingFile).canonicalFile.toPath().startsWith(rootProject.projectDir.parentFile.parentFile.parentFile.canonicalFile.toPath()) &&
            !signingStorePassword.isNullOrBlank() && !signingAlias.isNullOrBlank() && !signingKeyPassword.isNullOrBlank()) {
            "Independent release signing configuration required."
        }
    }
}

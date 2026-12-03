import org.gradle.api.file.Directory
import org.gradle.api.provider.Provider
import org.gradle.api.tasks.PathSensitivity

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val englishProject = "english-air-combat"
val gameProjects = listOf("car-game", "low-altitude-flight", englishProject)
val repositoryDirectory = rootProject.layout.projectDirectory.dir("..")
val hubAssets = layout.buildDirectory.dir("generated/gameAssets")
val englishAssets = layout.buildDirectory.dir("generated/englishGameAssets")

// 只在 Android 资源任务前整理网页；不依赖任何工程的 Pages 发布副作用。
fun registerGameAssets(taskName: String, projects: List<String>, output: Provider<Directory>) = tasks.register<Exec>(taskName) {
    group = "game assets"
    description = "Prepare offline web games for the Android app"
    workingDir(rootProject.projectDir)
    executable = providers.gradleProperty("gameNodeExecutable").orElse("node").get()
    args("scripts/prepare-games.mjs", "--output=${output.get().asFile.absolutePath}")
    if (projects.size == 1) args("--game=${projects.single()}")
    inputs.property("gameProjects", projects)
    inputs.files(rootProject.fileTree("scripts") { include("**/*.mjs") })
        .withPathSensitivity(PathSensitivity.RELATIVE)
    inputs.files(rootProject.fileTree("web") { include("**/*") })
        .withPathSensitivity(PathSensitivity.RELATIVE)
    projects.forEach { game ->
        inputs.files(fileTree(repositoryDirectory.dir(game)) {
            include("index.html", "package.json", "package-lock.json", "src/**", "scripts/**", "third-party/**")
            exclude("src/resource-sources.js")
        }).withPathSensitivity(PathSensitivity.RELATIVE)
    }
    outputs.dir(output)
}

val prepareGames = registerGameAssets("prepareGames", gameProjects, hubAssets)
val prepareEnglishGame = registerGameAssets("prepareEnglishGame", listOf(englishProject), englishAssets)
// 同时构建两个版本时，避免两次 npm ci 同时写入英语空战的依赖目录。
prepareEnglishGame.configure { mustRunAfter(prepareGames) }

android {
    namespace = "com.allan.gamehub"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.allan.gamehub"
        minSdk = 28
        targetSdk = 36
        versionCode = 1
        versionName = "1.0.0"
    }
    flavorDimensions += "edition"
    productFlavors {
        create("hub") {
            dimension = "edition"
            buildConfigField("boolean", "ENGLISH_ONLY", "false")
        }
        create("englishAirCombat") {
            dimension = "edition"
            applicationId = "com.allan.englishaircombat"
            minSdk = 31
            buildConfigField("boolean", "ENGLISH_ONLY", "true")
        }
    }
    sourceSets.getByName("hub").assets.srcDir(hubAssets)
    sourceSets.getByName("englishAirCombat").assets.srcDir(englishAssets)
    buildFeatures { buildConfig = true }
    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    androidResources { noCompress += listOf("gz", "wav") }
}

// AGP 合并各变体资源前，只准备该版本的离线文件。
tasks.configureEach {
    if (name.startsWith("merge") && name.endsWith("Assets")) {
        when {
            name.startsWith("mergeHub") -> dependsOn(prepareGames)
            name.startsWith("mergeEnglishAirCombat") -> dependsOn(prepareEnglishGame)
        }
    }
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.11.0")
    implementation("androidx.webkit:webkit:1.14.0")
}

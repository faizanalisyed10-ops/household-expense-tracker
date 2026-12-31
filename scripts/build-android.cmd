@echo off
setlocal
pushd "%~dp0.." || exit /b 1
set "JAVA_HOME=%CD%\.tools\jdk"
set "ANDROID_HOME=%CD%\.tools\sdk"
set "ANDROID_USER_HOME=%CD%\.tools\android-user"
set "PATH=%JAVA_HOME%\bin;%ANDROID_HOME%\platform-tools;%PATH%"
set "NODE_ENV=development"
set "tasks=:app:assembleDebug"
if /i "%~1"=="standalone" (
  set "NODE_ENV=production"
  rem Rebundle even when only the public values in .env.local changed.
  set "tasks=:app:createBundleReleaseJsAndAssets --rerun :app:assembleRelease"
) else if not "%~1"=="" (
  echo Usage: build-android.cmd [standalone]
  popd
  exit /b 1
)

if not exist "%JAVA_HOME%\bin\java.exe" goto missingTools
if not exist "%ANDROID_HOME%\platform-tools\adb.exe" goto missingTools
if not exist "android\gradlew.bat" (
  call npx.cmd expo prebuild --platform android --no-install
  if errorlevel 1 goto failed
)

rem Keep Gradle's React Native headers under the Windows path length limit.
if exist R:\ (
  echo Drive R: is in use. Choose a free drive for the temporary build mapping.
  goto failed
)
if not exist ".tools\gradle" mkdir ".tools\gradle"
subst.exe R: "%CD%\.tools\gradle" || goto failed
set "GRADLE_USER_HOME=R:\"
call android\gradlew.bat -p android --init-script "%CD%\scripts\windows-cmake.gradle" %tasks% "-PreactNativeArchitectures=arm64-v8a" --max-workers=3 --no-parallel --no-watch-fs --no-daemon
set "buildResult=%ERRORLEVEL%"
subst.exe R: /D
popd
exit /b %buildResult%

:missingTools
echo Missing project-local JDK or Android SDK. See README.md for the standard Expo build.
:failed
popd
exit /b 1

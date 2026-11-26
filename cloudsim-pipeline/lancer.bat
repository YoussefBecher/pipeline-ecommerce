@echo off
rem Compile et lance la simulation CloudSim (JDK 8+ requis : "javac -version" doit fonctionner)
cd /d "%~dp0"
if not exist bin mkdir bin
if not exist resultats mkdir resultats
javac -nowarn -source 8 -target 8 -cp lib\cloudsim-3.0.3.jar -d bin src\*.java || exit /b 1
java -cp "bin;lib\cloudsim-3.0.3.jar" PipelineSim
echo.
echo Fichier genere : resultats\resultats_cloudsim.csv (s'ouvre dans Excel)
pause

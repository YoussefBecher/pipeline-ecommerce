#!/bin/sh
cd "$(dirname "$0")"
mkdir -p bin resultats
javac -nowarn -cp lib/cloudsim-3.0.3.jar -d bin src/*.java || exit 1
java -cp bin:lib/cloudsim-3.0.3.jar PipelineSim

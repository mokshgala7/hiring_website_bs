PYTHON ?= $(shell if [ -x ../.venv/bin/python ]; then echo ../.venv/bin/python; else command -v python3; fi)

build-Backend:
	cp -R app.py admin.py config.py db.py engine.py manage.py bank.json migrations "$(ARTIFACTS_DIR)/"
	"$(PYTHON)" -m pip install --no-cache-dir --upgrade --target "$(ARTIFACTS_DIR)" --platform manylinux2014_x86_64 --implementation cp --python-version 3.12 --only-binary=:all: -r requirements.txt

"""The JustChat engine on Modal (modal.com). See cloud/README.md.

    modal run cloud/modal_app.py::build      # once: the native servers into the volume "justchat-native"
    modal run cloud/modal_app.py::fetch      # once: the models into the volume "justchat-models"
    modal deploy cloud/modal_app.py          # the engine as a web endpoint; JT_GPU, JT_REGION, JT_IDLE, JT_MAX choose how

The image is built from this repository as it is: src/engine, src/shared and the patches in native/. Redeploying after a change there brings it
to the cloud, which is how research done on the desktop engine reaches people who use the community cloud.
"""

import os
import pathlib
import subprocess

import modal

ROOT = pathlib.Path(__file__).resolve().parent.parent
NODE = "26.13.1"
GPU = os.environ.get("JT_GPU", "L4")
REGION = os.environ.get("JT_REGION") or None
IDLE = int(os.environ.get("JT_IDLE", "120"))
MAX = int(os.environ.get("JT_MAX", "1"))
OPT = "/opt/jt"

app = modal.App(os.environ.get("JT_APP", "justchat-engine"))
models = modal.Volume.from_name("justchat-models", create_if_missing=True)

native = modal.Volume.from_name("justchat-native", create_if_missing=True)

image = (
    modal.Image.from_registry("nvidia/cuda:12.8.1-devel-ubuntu24.04", add_python="3.12")
    .apt_install("git", "cmake", "build-essential", "curl", "xz-utils", "ca-certificates")
    .run_commands(
        f"curl -fsSL https://nodejs.org/dist/v{NODE}/node-v{NODE}-linux-x64.tar.xz | tar -xJ -C /usr/local --strip-components=1"
    )
    .add_local_file(ROOT / "package.json", f"{OPT}/package.json", copy=True)
    .add_local_file(ROOT / "resources/silero_vad.onnx", f"{OPT}/resources/silero_vad.onnx", copy=True)
    .add_local_dir(ROOT / "native", f"{OPT}/native", copy=True, ignore=["bin", "vcrt", "capture", "*.ps1"])
    .add_local_dir(ROOT / "cloud", f"{OPT}/cloud", copy=True, ignore=["__pycache__", "*.py"])
    .add_local_dir(ROOT / "src/shared", f"{OPT}/src/shared", copy=True)
    .add_local_dir(ROOT / "src/engine", f"{OPT}/src/engine", copy=True)
)
ENV = {"JT_MODELS": "/models", "JT_NATIVE": "/native", "JT_LOGS": "/tmp/jt-logs"}
NODE_CMD = ["node", "--experimental-strip-types", "--no-warnings", f"{OPT}/cloud/serve.ts"]


@app.function(image=image, volumes={"/native": native}, timeout=3600, cpu=16, memory=32768)
def build():
    """The native servers, into the volume "justchat-native". Again only when native/patch-*.mjs or cloud/build-native.sh change."""
    arch = os.environ.get("JT_CUDA_ARCH", "89")
    subprocess.run(["bash", f"{OPT}/cloud/build-native.sh"], env={**os.environ, "OUT": "/native/llama", "CUDA_ARCH": arch}, check=True)
    native.commit()


@app.function(image=image, volumes={"/models": models}, timeout=1800, cpu=2)
def fetch():
    subprocess.run(NODE_CMD + ["--fetch"], env={**os.environ, **ENV}, check=True)
    models.commit()
    print(subprocess.run(["ls", "-la", "/models"], capture_output=True, text=True).stdout)


@app.function(
    image=image,
    gpu=GPU,
    region=REGION,
    volumes={"/models": models, "/native": native},
    secrets=[modal.Secret.from_name("justchat-cloud")],
    scaledown_window=IDLE,
    max_containers=MAX,
    timeout=24 * 3600,
)
@modal.concurrent(max_inputs=64)
@modal.web_server(8000, startup_timeout=600)
def engine():
    subprocess.Popen(NODE_CMD, env={**os.environ, **ENV, "PORT": "8000"})

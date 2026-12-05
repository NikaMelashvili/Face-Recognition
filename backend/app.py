import base64
import io
import json
import os
import threading
import time
from functools import lru_cache

import cv2
import numpy as np
from flask import Flask, Response, jsonify, request
from flask_sock import Sock
from PIL import Image
from simple_websocket import ConnectionClosed

import database as db
from hand_tracking import HandTracker
from image_face_recognition import (
    ImageError,
    detect_and_recognize,
    known_faces,
    load_rgb,
    prepare_face_upload,
)

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = int(os.getenv("MAX_UPLOAD_MB", "100")) * 1024 * 1024
app.config["SOCK_SERVER_OPTIONS"] = {"ping_interval": 25}
sock = Sock(app)

db.init_db()

# Used for still images (uploads), shared across requests.
_static_hands = HandTracker(static_image_mode=True, max_num_hands=4)
_static_hands_lock = threading.Lock()

LIVE_FACE_SCALE = float(os.getenv("LIVE_FACE_SCALE", "0.5"))


def error(message, status):
    return jsonify({"error": message}), status


def clean_name(value):
    name = (value or "").strip()
    if not name:
        return None
    return name[:255]


# --------------------------------------------------------------------------
# Health
# --------------------------------------------------------------------------

@app.get("/api/health")
def health():
    return jsonify({"status": "ok"})


# --------------------------------------------------------------------------
# People / face photos
# --------------------------------------------------------------------------

@app.get("/api/people")
def get_people():
    return jsonify(db.list_people())


@app.post("/api/people")
def add_person():
    """Multipart form: name, images (one or more files), append ("true" to add
    photos to someone who already exists). Each image is checked on its own;
    the response says which were added and why others were rejected."""
    name = clean_name(request.form.get("name"))
    if not name:
        return error("Name is required", 400)

    files = request.files.getlist("images")
    if not files:
        return error("At least one image is required", 400)

    append = request.form.get("append", "false").lower() == "true"
    if not append and db.check_name_exists_in_db(name):
        return error(f'"{name}" already exists', 409)

    added, rejected = [], []
    for index, f in enumerate(files):
        label = f.filename or "image"
        try:
            jpeg, encoding, face_count = prepare_face_upload(f.read())
        except ImageError as e:
            rejected.append({"index": index, "file": label, "reason": str(e)})
            continue
        if encoding is None:
            rejected.append({"index": index, "file": label, "reason": "No face detected"})
            continue
        face_id = db.save_face_to_db(name, jpeg, encoding)
        entry = {"index": index, "file": label, "id": face_id}
        if face_count > 1:
            entry["warning"] = f"{face_count} faces found, used the largest"
        added.append(entry)

    if added:
        known_faces.invalidate()

    status = 201 if added else 400
    return jsonify({"name": name, "added": added, "rejected": rejected}), status


@app.patch("/api/people/<path:name>")
def rename_person(name):
    new_name = clean_name((request.get_json(silent=True) or {}).get("name"))
    if not new_name:
        return error("New name is required", 400)
    if new_name != name and db.check_name_exists_in_db(new_name):
        return error(f'"{new_name}" already exists', 409)
    if db.rename_person(name, new_name) == 0:
        return error("Person not found", 404)
    known_faces.invalidate()
    return jsonify({"name": new_name})


@app.delete("/api/people/<path:name>")
def delete_person(name):
    if db.delete_person(name) == 0:
        return error("Person not found", 404)
    known_faces.invalidate()
    return jsonify({"deleted": name})


@lru_cache(maxsize=1024)
def _thumbnail(face_id, size):
    data = db.get_face_image(face_id)
    if data is None:
        return None
    img = Image.open(io.BytesIO(data)).convert("RGB")
    img.thumbnail((size, size))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=85)
    return buf.getvalue()


@app.get("/api/faces/<int:face_id>/image")
def face_image(face_id):
    size = request.args.get("size", type=int)
    if size:
        data = _thumbnail(face_id, max(32, min(size, 1024)))
    else:
        data = db.get_face_image(face_id)
    if data is None:
        return error("Not found", 404)
    # Face ids are never reused, so the image for an id never changes.
    return Response(
        data, mimetype="image/jpeg",
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )


@app.delete("/api/faces/<int:face_id>")
def delete_face(face_id):
    if db.delete_face(face_id) == 0:
        return error("Not found", 404)
    known_faces.invalidate()
    return jsonify({"deleted": face_id})


# --------------------------------------------------------------------------
# Recognition on a still image
# --------------------------------------------------------------------------

@app.post("/api/recognize")
def recognize():
    """Multipart form: image. Optional hands=true to also detect hands."""
    f = request.files.get("image")
    if f is None:
        return error("Image is required", 400)
    try:
        img = load_rgb(f.read())
    except ImageError as e:
        return error(str(e), 400)

    # Very large photos make detection slow without improving it.
    img.thumbnail((1600, 1600))
    rgb = np.ascontiguousarray(np.asarray(img))

    faces = detect_and_recognize(rgb, upsample=1)
    hands = []
    if request.form.get("hands", "true").lower() == "true":
        with _static_hands_lock:
            hands = _static_hands.detect(rgb)

    return jsonify({
        "width": rgb.shape[1],
        "height": rgb.shape[0],
        "faces": faces,
        "hands": hands,
    })


# --------------------------------------------------------------------------
# Live video: the browser sends JPEG frames, the server sends back JSON with
# the faces and hands it found. The browser draws the overlay.
#   text message   -> settings, e.g. {"face": true, "hands": false}
#   binary message -> one JPEG frame; answered with one JSON message
# --------------------------------------------------------------------------

@sock.route("/ws/live")
def live(ws):
    tracker = HandTracker(static_image_mode=False)
    settings = {"face": True, "hands": True}
    try:
        while True:
            msg = ws.receive()
            if msg is None:
                continue
            if isinstance(msg, str):
                try:
                    data = json.loads(msg)
                except ValueError:
                    continue
                settings.update({k: bool(v) for k, v in data.items() if k in settings})
                continue

            started = time.perf_counter()
            frame = cv2.imdecode(np.frombuffer(msg, np.uint8), cv2.IMREAD_COLOR)
            if frame is None:
                ws.send(json.dumps({"error": "Could not decode frame"}))
                continue
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)

            result = {"width": rgb.shape[1], "height": rgb.shape[0], "faces": [], "hands": []}
            if settings["hands"]:
                result["hands"] = tracker.detect(rgb)
            if settings["face"]:
                result["faces"] = detect_and_recognize(rgb, scale=LIVE_FACE_SCALE)
            result["ms"] = round((time.perf_counter() - started) * 1000)
            ws.send(json.dumps(result))
    except ConnectionClosed:
        pass
    finally:
        tracker.close()


# --------------------------------------------------------------------------
# Original JSON/base64 endpoints, kept for existing API clients.
# --------------------------------------------------------------------------

@app.post("/add_face")
def legacy_add_face():
    try:
        data = request.get_json()
        name = clean_name(data["name"])
        if not name:
            return jsonify({"message": "Name is required"}), 400
        if db.check_name_exists_in_db(name):
            return jsonify({"message": "Person already exists"}), 409

        jpeg, encoding, _ = prepare_face_upload(base64.b64decode(data["image"]))
        if encoding is None:
            return jsonify({"message": "No face detected"}), 400

        db.save_face_to_db(name, jpeg, encoding)
        known_faces.invalidate()
        return jsonify({"message": f"{name} added successfully!"}), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.post("/recognize_image")
def legacy_recognize_image():
    data = request.get_json()
    try:
        img = load_rgb(base64.b64decode(data["image"]))
    except ImageError as e:
        return jsonify({"error": str(e)}), 400
    faces = detect_and_recognize(np.ascontiguousarray(np.asarray(img)))
    return jsonify({"matches": [f["name"] for f in faces]})


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "3200")), threaded=True)

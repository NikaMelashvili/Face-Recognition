import base64
import io
import threading

import cv2
from PIL import Image
from flask import Flask, request, jsonify

from database import save_face_to_db, load_faces_from_db, check_name_exists_in_db
from image_face_recognition import encode_face, recognize_faces
from live_recognition import (
    start_face_recognition,
    stop_face_recognition,
    initialize_camera,
    process_frame,
)

app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = 50 * 1024 * 1024

@app.route('/add_face', methods=['POST'])
def add_face():
    try:
        data = request.get_json()
        name = data['name']
        base64_image = data['image']

        if check_name_exists_in_db(name):
            return jsonify({"message": "Person already exists"}), 409

        img_data = base64.b64decode(base64_image)
        encoding = encode_face(img_data)

        if encoding is None:
            return jsonify({"message": "No face detected"}), 400

        save_face_to_db(name, img_data, encoding)
        return jsonify({"message": f"{name} added successfully!"}), 200

    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/recognize_image", methods=["POST"])
def recognize_image():
    data = request.get_json()
    base64_image = data["image"]

    image_data = base64.b64decode(base64_image)
    image = Image.open(io.BytesIO(image_data)).convert("RGB")

    buf = io.BytesIO()
    image.save(buf, format="JPEG")

    known_names, known_encodings = load_faces_from_db()
    matches = recognize_faces(buf.getvalue(), known_names, known_encodings)

    return jsonify({"matches": matches})


@app.route('/live_recognition', methods=['GET'])
def face_recognition_control():
    action = request.args.get("action")

    if action == "start":
        # This only flips a flag / loads known faces from the DB -- it
        # never touches the camera or a window, so it's safe to run on
        # a Flask request-handling thread on any OS.
        start_face_recognition()
        return jsonify({"message": "Live recognition started"}), 200

    if action == "stop":
        stop_face_recognition()
        return jsonify({"message": "Live recognition stopping"}), 200

    return jsonify({"error": "Invalid action"}), 400


def ui_loop():
    """Runs on the MAIN THREAD only. All camera and GUI (cv2.imshow /
    cv2.waitKey) calls happen here. On macOS this is a hard requirement --
    the camera session and every window are backed by AppKit/Core Animation
    layers, which will crash if touched from a background thread. Keeping
    everything camera/GUI-related in this single main-thread loop makes the
    app work the same way on Windows, macOS, and Linux."""
    initialize_camera()

    while True:
        frame = process_frame()
        if frame is not None:
            cv2.imshow("Live Face Recognition", frame)

        key = cv2.waitKey(1) & 0xFF
        if key == ord('q'):
            break

    cv2.destroyAllWindows()


if __name__ == "__main__":
    threading.Thread(
        target=lambda: app.run(host="0.0.0.0", port=3200, threaded=True),
        daemon=True
    ).start()

    ui_loop()
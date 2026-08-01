import platform
import threading

import cv2
import numpy as np
import face_recognition as fr

from database import load_faces_from_db
from hand_tracking import draw_hand_landmarks

# All camera + window (cv2.imshow/waitKey) calls must happen on the MAIN
# THREAD ONLY. On macOS the camera session and every on-screen window are
# backed by AppKit / Core Animation layers, which are not thread-safe --
# calling into them from a background thread is what causes the
# "layering" crashes you saw. Windows' backend doesn't enforce this, which
# is why the old code (which read frames on a worker thread) worked there
# but broke on Mac.
#
# Fix: the Flask route never touches the camera. It only flips a
# thread-safe flag / swaps the known-faces list. The actual cap.read(),
# face recognition processing, and cv2.imshow all happen in process_frame(),
# which app.py's ui_loop() calls from the main thread.

_lock = threading.Lock()
_state = {
    "running": False,
    "known_names": [],
    "known_encodings": [],
}

cap = None
latest_frame = None


def _pick_backend():
    """Pick a capture backend appropriate for the current OS."""
    system = platform.system()
    if system == "Darwin":
        return cv2.CAP_AVFOUNDATION
    if system == "Windows":
        return cv2.CAP_DSHOW
    return cv2.CAP_ANY


def initialize_camera():
    """Open the webcam. MUST be called from the main thread."""
    global cap
    if cap is not None:
        return

    backend = _pick_backend()
    cap = cv2.VideoCapture(0, backend)

    if not cap.isOpened():
        # Fall back to letting OpenCV auto-pick a backend, in case the
        # platform-specific one above isn't available in this build/env.
        cap = cv2.VideoCapture(0)

    if not cap.isOpened():
        raise RuntimeError("Camera failed to open")


def start_face_recognition():
    """Safe to call from any thread (e.g. a Flask request handler) -- it
    never touches the camera or a window, just shared state."""
    known_names, known_encodings = load_faces_from_db()
    with _lock:
        _state["known_names"] = known_names
        _state["known_encodings"] = known_encodings
        _state["running"] = True


def stop_face_recognition():
    with _lock:
        _state["running"] = False


def is_running():
    with _lock:
        return _state["running"]


def process_frame():
    """Grab one frame, run recognition on it if enabled, store the result
    in `latest_frame`. MUST be called from the main thread (this is what
    replaces the old background-thread `live_face_recognition` loop)."""
    global latest_frame

    if cap is None:
        return None

    ret, frame = cap.read()
    if not ret:
        return None

    with _lock:
        running = _state["running"]
        known_names = _state["known_names"]
        known_encodings = _state["known_encodings"]

    # Hand/finger landmarks are always drawn on the live feed, independent
    # of whether face recognition is toggled on.
    draw_hand_landmarks(frame)

    if running:
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        small = cv2.resize(rgb, (0, 0), fx=0.25, fy=0.25)

        locations = fr.face_locations(small)
        encodings = fr.face_encodings(small, locations)

        for (top, right, bottom, left), enc in zip(locations, encodings):
            name = "Unknown"
            if known_encodings:
                distances = fr.face_distance(known_encodings, enc)
                idx = np.argmin(distances)
                if distances[idx] < 0.6:
                    name = known_names[idx]

            top, right, bottom, left = top * 4, right * 4, bottom * 4, left * 4
            cv2.rectangle(frame, (left, top), (right, bottom), (0, 255, 0), 2)
            cv2.putText(
                frame, name, (left, bottom + 20),
                cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 0), 2
            )

    latest_frame = frame
    return frame
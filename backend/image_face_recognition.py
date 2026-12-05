"""Face encoding / matching. dlib's models are not thread-safe, so every call
into face_recognition goes through _fr_lock (the server handles requests and
live-video websockets on multiple threads)."""
import io
import os
import threading

import face_recognition as fr
import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

from database import load_faces_from_db

TOLERANCE = float(os.getenv("FACE_TOLERANCE", "0.6"))
MAX_STORED_DIM = 1024

_fr_lock = threading.Lock()


class ImageError(ValueError):
    pass


def load_rgb(image_data):
    """Decode bytes into an RGB numpy array, honouring EXIF rotation (phone
    photos are often stored sideways, which hides the face from the
    detector)."""
    try:
        img = Image.open(io.BytesIO(image_data))
        img = ImageOps.exif_transpose(img).convert("RGB")
    except (UnidentifiedImageError, OSError) as e:
        raise ImageError("Not a valid image file") from e
    return img


def _area(loc):
    top, right, bottom, left = loc
    return (bottom - top) * (right - left)


def prepare_face_upload(image_data):
    """Validate an uploaded photo for enrolment.

    Returns (jpeg_bytes, encoding, face_count). The stored image is
    downscaled so the DB doesn't fill with 10 MB phone photos. When there
    are several faces, the largest one is used."""
    img = load_rgb(image_data)
    img.thumbnail((MAX_STORED_DIM, MAX_STORED_DIM))
    arr = np.asarray(img)

    with _fr_lock:
        locations = fr.face_locations(arr)
        if not locations:
            # Small / distant faces: try again with more upsampling.
            locations = fr.face_locations(arr, number_of_times_to_upsample=2)
        if not locations:
            return None, None, 0
        largest = max(locations, key=_area)
        encoding = fr.face_encodings(arr, [largest])[0]

    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=90)
    return buf.getvalue(), encoding, len(locations)


def encode_face(image_data):
    """Kept for the legacy /add_face endpoint."""
    _, encoding, _ = prepare_face_upload(image_data)
    return encoding


class KnownFaces:
    """In-memory cache of the encodings in the DB. Invalidated whenever the
    faces table changes, so newly added people are recognised immediately,
    including in live sessions that are already running."""

    def __init__(self):
        self._lock = threading.Lock()
        self._names = []
        self._encodings = np.empty((0, 128))
        self._stale = True

    def invalidate(self):
        with self._lock:
            self._stale = True

    def snapshot(self):
        with self._lock:
            if self._stale:
                names, encodings = load_faces_from_db()
                self._names = names
                self._encodings = np.array(encodings) if encodings else np.empty((0, 128))
                self._stale = False
            return self._names, self._encodings

    def match(self, encoding):
        names, encodings = self.snapshot()
        if not names:
            return "Unknown", None
        distances = fr.face_distance(encodings, encoding)
        idx = int(np.argmin(distances))
        distance = float(distances[idx])
        return (names[idx] if distance < TOLERANCE else "Unknown"), distance


known_faces = KnownFaces()


def detect_and_recognize(rgb, scale=1.0, upsample=1):
    """Find and identify every face in an RGB array. `scale` < 1 runs the
    detector on a downscaled copy for speed; boxes are returned in the
    coordinates of the original array."""
    if scale != 1.0:
        small = np.asarray(
            Image.fromarray(rgb).resize(
                (max(1, int(rgb.shape[1] * scale)), max(1, int(rgb.shape[0] * scale)))
            )
        )
    else:
        small = rgb

    with _fr_lock:
        locations = fr.face_locations(small, number_of_times_to_upsample=upsample)
        encodings = fr.face_encodings(small, locations)

    results = []
    for (top, right, bottom, left), enc in zip(locations, encodings):
        name, distance = known_faces.match(enc)
        results.append({
            "name": name,
            "distance": distance,
            "box": {
                "top": int(top / scale),
                "right": int(right / scale),
                "bottom": int(bottom / scale),
                "left": int(left / scale),
            },
        })
    return results

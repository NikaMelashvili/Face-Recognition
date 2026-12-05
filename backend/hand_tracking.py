"""Hand landmark detection with MediaPipe. Instead of drawing onto the frame
(the browser draws the overlay now), this returns normalised landmark
coordinates."""
import threading

import mediapipe as mp

_mp_hands = mp.solutions.hands


class HandTracker:
    """One instance per video stream: in video mode MediaPipe tracks hands
    across frames, so streams must not share an instance."""

    def __init__(self, static_image_mode=False, max_num_hands=2):
        self._lock = threading.Lock()
        self._hands = _mp_hands.Hands(
            static_image_mode=static_image_mode,
            max_num_hands=max_num_hands,
            min_detection_confidence=0.5,
            min_tracking_confidence=0.5,
        )

    def detect(self, rgb):
        """`rgb` is an RGB numpy array as captured (not mirrored). Returns a
        list of {"handedness", "score", "landmarks": [[x, y, z], ...]} with x/y
        normalised to 0..1."""
        rgb.flags.writeable = False
        with self._lock:
            results = self._hands.process(rgb)

        hands = []
        if not results.multi_hand_landmarks:
            return hands

        handedness = results.multi_handedness or []
        for i, landmarks in enumerate(results.multi_hand_landmarks):
            label, score = None, None
            if i < len(handedness):
                c = handedness[i].classification[0]
                # MediaPipe assumes a mirrored (selfie) image. Our frames are
                # not mirrored, so its labels are swapped.
                label = {"Left": "Right", "Right": "Left"}.get(c.label, c.label)
                score = float(c.score)
            hands.append({
                "handedness": label,
                "score": score,
                "landmarks": [[lm.x, lm.y, lm.z] for lm in landmarks.landmark],
            })
        return hands

    def close(self):
        with self._lock:
            self._hands.close()

import cv2
import mediapipe as mp

# Pure CPU compute -- no window/camera handles involved, so unlike cv2.imshow
# this has no macOS main-thread requirement. Still called from the main
# thread here just to keep the whole pipeline in one place.
_mp_hands = mp.solutions.hands
_mp_drawing = mp.solutions.drawing_utils
_mp_styles = mp.solutions.drawing_styles

_hands = _mp_hands.Hands(
    static_image_mode=False,
    max_num_hands=2,
    min_detection_confidence=0.5,
    min_tracking_confidence=0.5,
)


def draw_hand_landmarks(frame):
    """Detect hands in `frame` (BGR, as read from cv2) and draw landmarks
    + connections directly onto it in place. Returns the frame."""
    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    rgb.flags.writeable = False
    results = _hands.process(rgb)

    if results.multi_hand_landmarks:
        for hand_landmarks in results.multi_hand_landmarks:
            _mp_drawing.draw_landmarks(
                frame,
                hand_landmarks,
                _mp_hands.HAND_CONNECTIONS,
                _mp_styles.get_default_hand_landmarks_style(),
                _mp_styles.get_default_hand_connections_style(),
            )

    return frame
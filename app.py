"""ClippaClippa - Subtitle Styling and Rendering Tool."""
import threading
import uvicorn
import webview

from backend.server import app

PORT = 44011


class Api:
    """Exposed to the frontend via window.pywebview.api.*"""

    def __init__(self):
        self._window = None

    def set_window(self, window):
        self._window = window

    def open_file_dialog(self, title, file_types):
        """Open a native file dialog and return the selected path (or None)."""
        if not self._window:
            return None
        dialog_type = getattr(webview, "FileDialog", None)
        open_flag = dialog_type.OPEN if dialog_type else webview.OPEN_DIALOG
        result = self._window.create_file_dialog(
            open_flag,
            allow_multiple=False,
            file_types=tuple(file_types),
        )
        if result and len(result) > 0:
            return result[0]
        return None

    def save_file_dialog(self, title, file_types, save_filename=""):
        """Open a native save dialog and return the selected path (or None)."""
        if not self._window:
            return None
        dialog_type = getattr(webview, "FileDialog", None)
        save_flag = dialog_type.SAVE if dialog_type else webview.SAVE_DIALOG
        result = self._window.create_file_dialog(
            save_flag,
            save_filename=save_filename,
            file_types=tuple(file_types),
        )
        if result:
            return result if isinstance(result, str) else result[0]
        return None


api = Api()


def start_server():
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")


def on_loaded():
    pass


def main():
    server_thread = threading.Thread(target=start_server, daemon=True)
    server_thread.start()

    window = webview.create_window(
        "ClippaClippa",
        url=f"http://127.0.0.1:{PORT}",
        width=1400,
        height=900,
        min_size=(1100, 700),
        resizable=True,
        js_api=api,
    )
    api.set_window(window)
    webview.start(debug=False)


if __name__ == "__main__":
    main()

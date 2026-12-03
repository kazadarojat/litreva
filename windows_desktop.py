"""Launch the Litreva workspace in a dedicated Windows app window."""
import argparse
import configparser
import ctypes
from ctypes import wintypes
import hashlib
import logging
import os
from pathlib import Path
import ssl
import subprocess
import sys
import threading
from urllib.request import urlopen
from urllib.parse import urlsplit
import webbrowser


def message(text, error=False):
    ctypes.windll.user32.MessageBoxW(None, text, "Litreva", 0x10 if error else 0x40)


def data_directory(override):
    base = Path(sys.executable if getattr(sys, "frozen", False) else __file__).resolve().parent
    config = configparser.ConfigParser(interpolation=None)
    config.read(base / "Litreva.ini", encoding="utf-8-sig")
    configured = override or os.getenv("LITREVA_DATA") or config.get("workspace", "data_directory", fallback="")
    if configured:
        return (base / Path(os.path.expandvars(configured)).expanduser()).resolve()
    return Path(os.environ["LOCALAPPDATA"]) / "Litreva" / "data"


def browser_executable():
    import winreg

    for name, vendor in (("msedge.exe", r"Microsoft\Edge"), ("chrome.exe", r"Google\Chrome")):
        for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
            try:
                with winreg.OpenKey(hive, rf"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{name}") as key:
                    path = Path(winreg.QueryValueEx(key, "")[0].strip('"'))
                    if path.is_file():
                        return path
            except (OSError, TypeError):
                pass
        for variable in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"):
            if directory := os.getenv(variable):
                path = Path(directory) / vendor / "Application" / name
                if path.is_file():
                    return path
    return None


def open_window(url, profile):
    browser = browser_executable()
    if not browser:
        if not webbrowser.open(url):
            raise RuntimeError("Tidak dapat membuka browser. Pasang Microsoft Edge atau Google Chrome.")
        message("Litreva terbuka di browser. Klik OK untuk menghentikan aplikasi setelah selesai.")
        return

    environment = {name: value for name, value in os.environ.items() if not name.startswith("LITREVA_")
                   and not any(word in name.upper() for word in ("API_KEY", "API_TOKEN", "INST_TOKEN", "CLIENT_SECRET"))}
    args = [str(browser), f"--app={url}", f"--user-data-dir={profile}", "--no-first-run",
            "--no-default-browser-check", "--disable-background-mode"]
    dll = ctypes.windll.kernel32.SetDllDirectoryW
    bundled = getattr(sys, "_MEIPASS", None)
    if bundled:
        dll(None)
    try:
        child = subprocess.Popen(args, env=environment)
    finally:
        if bundled:
            dll(bundled)
    if child.wait():
        raise RuntimeError("Jendela Litreva gagal dibuka. Coba jalankan kembali.")


def run(directory, serve_only=False, requested_port=0):
    os.environ["LITREVA_DATA"] = str(directory)
    import orcid_login
    from server import Handler, ThreadingHTTPServer, seed

    tls = None
    port = requested_port
    if not requested_port and (config := orcid_login.settings()):
        callback = urlsplit(config[2])
        if callback.hostname != "127.0.0.1":
            raise ValueError("Callback ORCID untuk aplikasi Windows harus memakai alamat 127.0.0.1 yang terdaftar.")
        port = callback.port or (443 if callback.scheme == "https" else 80)
        if callback.scheme == "https":
            tls_dir = Path(os.environ["LOCALAPPDATA"]) / "Litreva" / "orcid-tls"
            tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            tls.minimum_version = ssl.TLSVersion.TLSv1_2
            tls.load_cert_chain(tls_dir/"loopback.pem", tls_dir/"loopback-key.pem")
    seed()
    with ThreadingHTTPServer(("127.0.0.1",port),Handler) as http:
        if tls:
            http.socket=tls.wrap_socket(http.socket,server_side=True)
        url=f"{'https' if tls else 'http'}://127.0.0.1:{http.server_port}/"
        logging.info("Workspace ready at %s",url)
        if serve_only:
            http.serve_forever()
            return
        worker=threading.Thread(target=http.serve_forever,daemon=True)
        worker.start()
        try:
            open_window(url,directory/"desktop-browser")
        finally:
            http.shutdown()
            worker.join()


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--data-dir")
    parser.add_argument("--serve-only",action="store_true",help=argparse.SUPPRESS)
    parser.add_argument("--port",type=int,default=0)
    args=parser.parse_args()
    if not 0<=args.port<=65535:
        parser.error("--port harus antara 0 dan 65535")
    kernel=ctypes.WinDLL("kernel32",use_last_error=True)
    kernel.CreateMutexW.argtypes=[wintypes.LPVOID,wintypes.BOOL,wintypes.LPCWSTR]
    kernel.CreateMutexW.restype=wintypes.HANDLE
    kernel.CloseHandle.argtypes=[wintypes.HANDLE]
    mutex=None
    try:
        directory=data_directory(args.data_dir)
        directory.mkdir(parents=True,exist_ok=True)
        identifier=hashlib.sha256(os.path.normcase(str(directory)).encode()).hexdigest()
        mutex=kernel.CreateMutexW(None,False,"Local\\Litreva-"+identifier)
        last_error=ctypes.get_last_error()
        if not mutex:
            raise ctypes.WinError(last_error)
        if last_error==183:
            if not args.serve_only:
                if args.port:
                    url=f"http://127.0.0.1:{args.port}/"
                    try:
                        with urlopen(url+"api/health",timeout=2) as response:
                            ready=response.status==200 and b'"Litreva"' in response.read(512)
                    except OSError:
                        ready=False
                    if ready:
                        open_window(url,directory/"desktop-browser")
                        return 0
                message("Litreva sudah berjalan untuk ruang kerja ini.")
            return 1
        logging.basicConfig(filename=directory/"desktop.log",encoding="utf-8",
                            level=logging.INFO,format="%(asctime)s %(levelname)s %(message)s")
        run(directory,args.serve_only,args.port)
        return 0
    except Exception as error:
        logging.exception("Litreva failed to start")
        if not args.serve_only:
            message("Litreva tidak dapat dibuka.\n\n"+str(error),error=True)
        return 1
    finally:
        if mutex:
            kernel.CloseHandle(mutex)


if __name__=="__main__":
    sys.exit(main())

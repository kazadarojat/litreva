"""Protect saved provider settings with the current Windows user's DPAPI key."""
import ctypes
from ctypes import wintypes


class Blob(ctypes.Structure):
    _fields_ = [("size", wintypes.DWORD), ("data", ctypes.c_void_p)]


def protect(value, *, decrypt=False):
    source = ctypes.create_string_buffer(value)
    incoming = Blob(len(value), ctypes.addressof(source))
    outgoing = Blob()
    crypt = ctypes.windll.crypt32
    operation = crypt.CryptUnprotectData if decrypt else crypt.CryptProtectData
    if not operation(ctypes.byref(incoming), None, None, None, None, 1, ctypes.byref(outgoing)):
        raise ValueError("Windows tidak dapat membuka atau menyimpan konfigurasi penyedia AI.")
    try:
        return ctypes.string_at(outgoing.data, outgoing.size)
    finally:
        free = ctypes.windll.kernel32.LocalFree
        free.argtypes = [ctypes.c_void_p]
        free(outgoing.data)

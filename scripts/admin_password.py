#!/usr/bin/env python3
"""Make a new admin password hash for web/config.js:  python scripts/admin_password.py"""
import base64, getpass, hashlib, os
pw = getpass.getpass("New admin password: ")
if pw != getpass.getpass("Again: "):
    raise SystemExit("Passwords differ.")
salt, it = os.urandom(16), 310000
h = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt, it)
print(f"adminPassword: {{ salt: '{base64.b64encode(salt).decode()}', iterations: {it}, hash: '{base64.b64encode(h).decode()}' }},")

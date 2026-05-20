"""Runner: alembic upgrade head → seed_nehim → seed_operator_user.

Run from api/ directory:
    .venv/Scripts/python.exe scripts/run_seed.py
"""
import asyncio
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
API_DIR = os.path.dirname(HERE)
PYTHON = sys.executable

def run(cmd: list[str], cwd: str = API_DIR) -> int:
    print(f"\n>>> {' '.join(cmd)}")
    result = subprocess.run(cmd, cwd=cwd, capture_output=False)
    return result.returncode


if __name__ == "__main__":
    # 1. Alembic upgrade
    rc = run([PYTHON, "-m", "alembic", "upgrade", "head"])
    if rc != 0:
        print(f"alembic failed (exit {rc}) — aborting.")
        sys.exit(rc)

    # 2. Seed carrier + drivers + trucks
    rc = run([PYTHON, "scripts/seed_nehim.py"])
    if rc != 0:
        print(f"seed_nehim failed (exit {rc}) — aborting.")
        sys.exit(rc)

    # 3. Seed operator user
    rc = run([PYTHON, "scripts/seed_operator_user.py"])
    if rc != 0:
        print(f"seed_operator_user failed (exit {rc}).")
        sys.exit(rc)

    print("\nAll done.")

#!/usr/bin/env python3
"""Run the vehicle launcher's offline installation preview from a freshly extracted release."""
from pathlib import Path
import os
import subprocess
import sys
import tempfile
import zipfile


def main(archive):
    with tempfile.TemporaryDirectory() as temporary:
        directory = Path(temporary)
        with zipfile.ZipFile(archive) as package:
            package.extractall(directory)
        bundle, = directory.iterdir()
        if os.name == 'nt':
            command = [os.environ['COMSPEC'], '/d', '/c', 'play-vehicles.bat', '--dry-run']
        else:
            launcher = 'play-vehicles.command' if sys.platform == 'darwin' else 'play-vehicles.sh'
            command = ['/bin/sh', launcher, '--dry-run']
        preview = subprocess.run(command, cwd=bundle, check=True, stdout=subprocess.PIPE, text=True)
        print(preview.stdout, end='')
        for name in ('people', 'people-motions', 'people-styles', 'radio'):
            if not any(line.startswith(name + ': ') and ' files pinned by ' in line
                       for line in preview.stdout.splitlines()):
                raise SystemExit(f'{name} was missing from the release installation preview')
        if (bundle / 'external').exists():
            raise SystemExit('an installation preview must leave the release data untouched')


if __name__ == '__main__':
    main(sys.argv[1])

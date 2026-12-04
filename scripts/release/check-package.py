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
                extension = 'command' if sys.platform == 'darwin' else 'sh'
                launcher = f'play-vehicles.{extension}'
                for name in (launcher, f'play.{extension}', 'eo-app'):
                    mode = package.getinfo(f'{bundle.name}/{name}').external_attr >> 16
                    if not mode & 0o111:
                        raise SystemExit(f'{name} is missing its executable permission in the archive')
                    # zipfile.extractall does not restore Unix permissions.
                    (bundle / name).chmod(mode & 0o777)
                command = [str(bundle / launcher), '--dry-run']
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

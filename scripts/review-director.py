import sys,subprocess
subprocess.run(['node','scripts/zodiac-director-check.cjs',sys.argv[1]],check=True)

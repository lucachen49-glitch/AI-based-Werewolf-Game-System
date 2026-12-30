import subprocess,sys
subprocess.run(['node','scripts/zodiac-behavior.cjs',sys.argv[1]],check=True)

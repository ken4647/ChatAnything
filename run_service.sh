#!/bin/bash

_SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"

python3 server.py > ${_SCRIPT_DIR}/service.log


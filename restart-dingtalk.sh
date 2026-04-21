#!/bin/bash
pkill -f "dingtalk-stream"
sleep 2
cd /Users/yanghuangmei/.cursor/quality-hub
source ~/.nvm/nvm.sh && nvm use 22
exec node scripts/dingtalk-stream.js

#!/bin/sh
# Importa e ativa os workflows do OpsPilot e inicia o n8n.
set -e
echo "[opspilot] importando workflows..."
n8n import:workflow --separate --input=/opspilot/workflows
echo "[opspilot] ativando workflows..."
n8n update:workflow --all --active=true
echo "[opspilot] iniciando n8n"
exec n8n start

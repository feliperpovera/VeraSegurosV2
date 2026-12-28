#!/usr/bin/env python3
"""Crea (o actualiza) el flujo de Azure verabot-guardar, que guarda un archivo en OneDrive dentro de _Comercial/Clientes,
y le entrega su dirección a la función onedrive sin mostrarla. Usa la conexión de SharePoint que ya está autorizada (sharepoint-verabot).

Uso (con la sesión de Azure CLI de info@): python3 tools/azure-guardar.py <ruta a lectura.token>
El flujo recibe { carpeta, nombre, contenido (base64) }, rechaza rutas con ".." o que empiecen por "/", y nunca escribe fuera de Clientes."""
import json, os, ssl, subprocess, sys, urllib.request

RG, ORIGEN, NOMBRE, API = "rg-vera-bot", "verabot-archivos", "verabot-guardar", "api-version=2019-05-01"
SITIO, FUNCION = "https://veraseguroscom.sharepoint.com/sites/VeraSeguros", "https://cwfvqusyvfdohjmgefli.supabase.co/functions/v1/onedrive"

def az(*a, entrada=None):
    r = subprocess.run(["az", *a], input=entrada, capture_output=True, text=True)
    if r.returncode: sys.exit("Azure: " + r.stderr.strip()[:400])
    return json.loads(r.stdout) if r.stdout.strip() else {}

sub = az("account", "show")["id"]
base = f"https://management.azure.com/subscriptions/{sub}/resourceGroups/{RG}/providers/Microsoft.Logic/workflows"
origen = az("rest", "--method", "get", "--url", f"{base}/{ORIGEN}?{API}")
conexion = "@parameters('$connections')['sharepointonline']['connectionId']"
b = lambda k: f"@coalesce(triggerBody()?['{k}'], '')"
flujo = {"location": origen["location"], "properties": {"state": "Enabled", "parameters": origen["properties"]["parameters"], "definition": {
    "$schema": "https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#", "contentVersion": "1.0.0.0",
    "parameters": {"$connections": {"defaultValue": {}, "type": "Object"}},
    "triggers": {"Pedido": {"type": "Request", "kind": "Http", "inputs": {"method": "POST", "schema": {"type": "object", "properties": {k: {"type": "string"} for k in ("carpeta", "nombre", "contenido")}}}}},
    "actions": {"Valido": {"type": "If", "runAfter": {},
        "expression": {"and": [{"not": {"equals": [b("carpeta"), ""]}}, {"not": {"equals": [b("nombre"), ""]}}, {"not": {"equals": [b("contenido"), ""]}}, {"not": {"contains": [b("carpeta"), ".."]}},
                               {"not": {"startsWith": [b("carpeta"), "/"]}}, {"not": {"contains": [b("carpeta"), "\\"]}}, {"not": {"contains": [b("nombre"), "/"]}}, {"not": {"contains": [b("nombre"), "\\"]}}]},
        "actions": {
            "Crear": {"type": "ApiConnection", "runAfter": {}, "inputs": {"host": {"connection": {"name": conexion}}, "method": "post",
                "path": f"/datasets/@{{encodeURIComponent(encodeURIComponent('{SITIO}'))}}/files",
                "queries": {"folderPath": "@{concat('/Documentos compartidos/_Comercial/Clientes/', triggerBody()?['carpeta'])}", "name": "@triggerBody()?['nombre']", "queryParametersSingleEncoded": True},
                "body": "@base64ToBinary(triggerBody()?['contenido'])"}, "runtimeConfiguration": {"contentTransfer": {"transferMode": "Chunked"}}},
            "Ok": {"type": "Response", "kind": "Http", "runAfter": {"Crear": ["Succeeded"]}, "inputs": {"statusCode": 200, "body": "@body('Crear')"}},
            "Fallo": {"type": "Response", "kind": "Http", "runAfter": {"Crear": ["Failed", "TimedOut"]}, "inputs": {"statusCode": 502, "body": "@outputs('Crear')"}}},
        "else": {"actions": {"Rechazo": {"type": "Response", "kind": "Http", "runAfter": {}, "inputs": {"statusCode": 400, "body": {"message": "Carpeta o nombre no válidos"}}}}}}},
    "outputs": {}}}}
hecho = az("rest", "--method", "put", "--url", f"{base}/{NOMBRE}?{API}", "--body", json.dumps(flujo))
print("Flujo:", hecho.get("name"), hecho.get("properties", {}).get("state"))
if len(sys.argv) > 1:  # la dirección va directo a la función, nunca a la pantalla
    url = az("rest", "--method", "post", "--url", f"{base}/{NOMBRE}/triggers/Pedido/listCallbackUrl?{API}")["value"]
    pedido = urllib.request.Request(FUNCION, data=json.dumps({"nube_url": url}).encode(), headers={"content-type": "application/json", "x-t": open(sys.argv[1]).read().strip()})
    certs = ssl.create_default_context(cafile="/etc/ssl/cert.pem") if os.path.exists("/etc/ssl/cert.pem") else None  # el Python del Mac no trae certificados propios
    try: print("Función onedrive:", urllib.request.urlopen(pedido, timeout=30, context=certs).read().decode()[:80])
    except Exception as e: print("Función onedrive: no la recibió ·", str(getattr(e, "code", e))[:60])

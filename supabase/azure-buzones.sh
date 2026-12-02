#!/usr/bin/env bash
# Crea una Logic App por buzón ("verabot-buzon-operaciones1", ...): cada correo nuevo con PDF en la bandeja de entrada de
# operaciones1@, operaciones2@ y mariaisabelhernandez@ → función caratulas de Supabase, igual que info@ (verabot-caratulas).
# Usa la misma conexión office365-verabot (info@): antes, en Microsoft 365 (Exchange → Buzones → cada buzón → Delegación →
# "Leer y administrar / Acceso total"), dale a info@veraseguros.com acceso a esos tres buzones. No toca las Logic Apps que ya existen.
# Las copias repetidas (el mismo PDF en dos buzones) las descarta la función caratulas.
# Correr en Azure Cloud Shell (Bash). Pide la clave: Supabase → Table Editor → config_interna → caratulas_key.
set -euo pipefail
SUB=9ece0ebf-9133-434e-a821-58beb23f75c2
RG=rg-vera-bot
LOC=northcentralus
read -rsp "Clave caratulas_key: " CLAVE; echo
# Al pegar, la consola puede agregar caracteres invisibles: se deja solo la clave (letras y números).
CLAVE=$(printf %s "$CLAVE" | sed 's/\x1b\[20[01]~//g' | tr -cd 'A-Za-z0-9')
[ ${#CLAVE} -ge 20 ] || { echo "La clave no se pegó bien (${#CLAVE} caracteres). Vuelve a correr el comando."; exit 1; }

cat > /tmp/caratulas.json <<'JSON'
{
  "location": "__LOC__",
  "properties": {
    "state": "Enabled",
    "definition": {
      "$schema": "https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#",
      "contentVersion": "1.0.0.0",
      "parameters": { "$connections": { "type": "Object" }, "clave": { "type": "SecureString" } },
      "triggers": {
        "Correo_con_adjunto": {
          "type": "ApiConnection",
          "recurrence": { "frequency": "Minute", "interval": 3 },
          "splitOn": "@triggerBody()?['value']",
          "inputs": {
            "host": { "connection": { "name": "@parameters('$connections')['office365']['connectionId']" } },
            "method": "get",
            "path": "/v2/SharedMailbox/Mail/OnNewEmail",
            "queries": { "mailboxAddress": "__BUZON__", "folderId": "Inbox", "importance": "Any", "hasAttachments": true, "includeAttachments": true }
          }
        }
      },
      "actions": {
        "Cada_adjunto": {
          "type": "Foreach",
          "foreach": "@triggerBody()?['attachments']",
          "actions": {
            "Es_PDF": {
              "type": "If",
              "expression": { "or": [
                { "contains": [ "@toLower(coalesce(items('Cada_adjunto')?['contentType'], ''))", "pdf" ] },
                { "endsWith": [ "@toLower(coalesce(items('Cada_adjunto')?['name'], ''))", ".pdf" ] }
              ] },
              "actions": {
                "Enviar_a_Supabase": {
                  "type": "Http",
                  "inputs": {
                    "method": "POST",
                    "uri": "https://cwfvqusyvfdohjmgefli.supabase.co/functions/v1/caratulas",
                    "headers": { "content-type": "application/json", "x-clave": "@parameters('clave')" },
                    "body": {
                      "mensaje": "@triggerBody()?['id']",
                      "de": "@triggerBody()?['from']",
                      "asunto": "@triggerBody()?['subject']",
                      "recibido": "@triggerBody()?['receivedDateTime']",
                      "nombre": "@items('Cada_adjunto')?['name']",
                      "contenido": "@items('Cada_adjunto')?['contentBytes']"
                    },
                    "retryPolicy": { "type": "exponential", "count": 4, "interval": "PT1M" }
                  }
                }
              },
              "else": { "actions": {} }
            }
          },
          "runtimeConfiguration": { "concurrency": { "repetitions": 1 } }
        }
      },
      "outputs": {}
    },
    "parameters": {
      "$connections": { "value": { "office365": {
        "connectionId": "/subscriptions/__SUB__/resourceGroups/__RG__/providers/Microsoft.Web/connections/office365-verabot",
        "connectionName": "office365-verabot",
        "id": "/subscriptions/__SUB__/providers/Microsoft.Web/locations/__LOC__/managedApis/office365"
      } } },
      "clave": { "value": "__CLAVE__" }
    }
  }
}
JSON
for BUZON in operaciones1@veraseguros.com operaciones2@veraseguros.com mariaisabelhernandez@veraseguros.com; do
  NOMBRE="verabot-buzon-$(printf %s "$BUZON" | cut -d@ -f1)"
  sed "s|__SUB__|$SUB|g; s|__RG__|$RG|g; s|__LOC__|$LOC|g; s|__CLAVE__|$CLAVE|; s|__BUZON__|$BUZON|" /tmp/caratulas.json > /tmp/buzon.json
  az rest --method put \
    --url "https://management.azure.com/subscriptions/$SUB/resourceGroups/$RG/providers/Microsoft.Logic/workflows/$NOMBRE?api-version=2019-05-01" \
    --headers Content-Type=application/json --body @/tmp/buzon.json --query "{nombre:name, estado:properties.state}" -o table
done
rm -f /tmp/buzon.json
rm -f /tmp/caratulas.json
echo "Listo. Envía un PDF de prueba a operaciones1@ y revisa en el CRM → Por revisar (llega a la cola y se lee en la tarea diaria)."

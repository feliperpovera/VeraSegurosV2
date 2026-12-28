#!/usr/bin/python3
"""Prueba de punta a punta del cotizador de autos con la identidad de prueba (sin costo, sin correos, sin WhatsApp).

Uso: /usr/bin/python3 tools/prueba-autos.py (el de macOS: trae los certificados) <codigo>
El código está en Supabase: select v from config_interna where k='prueba_codigo';
Identidad: pruebas@veraseguros.com · celular 3000000000 · cédula 1000000000.
"""
import json, sys, urllib.request

API = "https://cwfvqusyvfdohjmgefli.supabase.co/functions/v1/autos"
CLIENTE = {"placa": "ABC123", "nombre": "Prueba", "apellido": "Vera", "cedula": "1000000000", "nacimiento": "1990-01-01", "genero": "M",
           "ciudad": "05001000", "telefono": "3000000000", "email": "pruebas@veraseguros.com", "acepta": True, "via": "correo"}


def post(url, cuerpo):
    req = urllib.request.Request(url, json.dumps(cuerpo).encode(), {"origin": "https://veraseguros.com", "content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        return {"http": e.code, **json.loads(e.read() or b"{}")}


def main(codigo):
    pasos = []
    def paso(nombre, r, bien):
        pasos.append(bien)
        print(f"{'OK ' if bien else 'MAL'} {nombre}: {json.dumps(r, ensure_ascii=False)[:160]}")
        return r
    r = post(API, {"accion": "codigo_correo", "correo": CLIENTE["email"]}); paso("código por correo (no se envía)", r, r.get("ok"))
    r = post(API, {"accion": "sms", "telefono": CLIENTE["telefono"]}); paso("código por SMS (sin Twilio)", r, r.get("ok"))
    rep = {"nombre": "Prueba", "apellido": "Vera", "doc": "1000000000", "tel": "3000000001", "email": "pruebas2@veraseguros.com"}
    emp = {"nit": "900000000", "razon": "Empresa de Prueba SAS", "direccion": "", "rep": rep}
    r = post(API, {"accion": "cotizar", **CLIENTE, "empresa": emp, "codigo": codigo}); paso("empresa sin persona de contacto", r, r.get("ok") and r.get("prueba"))
    con = {"nombre": "Contacto", "tel": CLIENTE["telefono"], "email": CLIENTE["email"]}
    r = post(API, {"accion": "cotizar", **CLIENTE, "empresa": {**emp, "contacto": con}, "codigo": codigo}); paso("empresa con persona de contacto", r, r.get("ok") and r.get("prueba"))
    r = post(API, {"accion": "codigo_wa", "telefono": CLIENTE["telefono"]}); paso("código por WhatsApp (no se envía)", r, r.get("ok"))
    r = post(API, {"accion": "codigo_wa", "telefono": "604"}); paso("celular inválido se rechaza", r, r.get("error") == "telefono")
    r = post(API, {"accion": "cotizar", **CLIENTE, "email": "pruebas2@veraseguros.com", "via": "whatsapp", "codigo": "000001"}); paso("WhatsApp: código sin pedir se rechaza", r, r.get("error") == "codigo")
    sura = {"accion": "cotizar", "placa": "ABC123", "doc": "1000000000", "ciudad": "05001", "nombres": "Prueba", "apellidos": "Vera", "nacimiento": "1990-01-01", "telefono": CLIENTE["telefono"], "email": CLIENTE["email"], "acepta": True, "via": "whatsapp"}
    r = post(API + "-sura", {**sura, "codigo": "000001"}); paso("SURA: código equivocado se rechaza", r, r.get("error") == "codigo")
    r = post(API + "-sura", {**sura, "codigo": codigo}); paso("SURA: código correcto", r, r.get("prueba"))
    r = post(API + "-sura", {**sura, "email": "pruebas2@veraseguros.com", "codigo": codigo}); paso("SURA: el código fijo no sirve con otro correo", r, r.get("error") == "codigo")
    r = post(API, {"accion": "cotizar", **CLIENTE, "codigo": "000001"}); paso("código equivocado se rechaza", r, r.get("error") == "codigo")
    r = post(API, {"accion": "cotizar", **CLIENTE, "cedula": CLIENTE["telefono"], "codigo": codigo}); paso("cédula igual al celular se explica", r, r.get("error") == "iguales")
    r = post(API, {"accion": "cotizar", **CLIENTE, "uso": "taxi_urbano", "placa_tipo": "publico", "codigo": codigo}); paso("cotizar utilitario/público", r, r.get("ok") and r.get("prueba"))
    c = post(API, {"accion": "cotizar", **CLIENTE, "codigo": codigo}); paso("cotizar", c, c.get("ok") and c.get("prueba"))
    if not c.get("ok"):
        return sys.exit(1)
    o = post(API, {"accion": "ofertas", "id": c["id"], "t": c["t"]})
    paso("ofertas", {"estado": o.get("estado"), "ofertas": len(o.get("ofertas", []))}, o.get("estado") == "prueba" and o.get("ofertas"))
    of = {k: o["ofertas"][0].get(k) for k in ("id", "aseguradora", "plan")}
    r = post(API + "-elegir", {"id": c["id"], "t": c["t"], "oferta": of}); paso("elegir (Quiero esta)", r, r.get("ok") and r.get("prueba"))
    r = post(API, {"accion": "expedir", "id": c["id"], "t": c["t"], "acepta": True, "oferta": of}); paso("expedir", r, r.get("ok") and r.get("prueba"))
    print(f"\nVer en la página: https://veraseguros.com/seguros/auto/?ver={c['id']}.{c['t']}#cotizador")
    print("TODO BIEN" if all(bool(p) for p in pasos) else "HAY FALLAS")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])

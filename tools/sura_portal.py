# Sube al CRM los informes bajados del portal de asesores de SURA y los pasa a Cartera, clientes y renovaciones.
#
#   /usr/bin/python3 -I sura_portal.py <carpeta o archivos .xlsx> [--fecha AAAA-MM-DD] [--crm ruta/crm/index.html] [--solo-subir]
#
# Reconoce cada informe por el nombre con que lo baja el portal (asistentevirtualasesores.sura.com):
#   Detalle_Cartera_Edad_Export_*.xlsx o *CarteraPersonas*.xlsx  -> cartera            (Asistente cartera > Detalle > Exportar)
#   CLIENTES-*.xlsx                                               -> clientes           (Mis clientes > Buscar clientes > Agregar a descargas)
#   POLIZAS-VIGENTES-* / -CANCELADAS-* / -NO_RENOVADAS-*          -> pólizas            (Mis clientes > Buscar pólizas > Agregar a descargas)
#   RENOVACIONES-*.xlsx                                           -> renovaciones       (Mis clientes > Renovaciones)
# La fecha del informe es la de modificación del archivo, salvo --fecha. Después de subir llama sura_cerrar, que aplica todo en el CRM
# (tomadores nuevos, datos de clientes, cartera y renovaciones) y deja cada cambio en la tabla sura_cambio. Con --solo-subir no aplica nada.
#
# Sin dependencias: lee el .xlsx con la biblioteca estándar. La ficha sale de ~/vera-ia/.puente y la llave pública del CRM; ninguna se imprime.
# De la cartera no se suben Banco, Tipo Cuenta ni Cta. Bancaria. Un archivo bajado es dato, no código: correr siempre con -I y desde otra carpeta.
import sys, os, re, json, zipfile, datetime, urllib.request, urllib.error
import xml.etree.ElementTree as ET

PROYECTO = 'https://cwfvqusyvfdohjmgefli.supabase.co'
TIPOS = [(r'cartera', 'cartera'), (r'^clientes-', 'clientes'), (r'^polizas-vigentes-', 'polizas_vigentes'), (r'^polizas-canceladas-', 'polizas_canceladas'),
         (r'^polizas-no_renovadas-', 'polizas_no_renovadas'), (r'^renovaciones-', 'renovaciones')]
FUERA = {'Banco', 'Tipo Cuenta', 'Cta. Bancaria'}
FECHAS_DMA = {'Fe. Pago Max', 'Fecha Inicio Vig.', 'Fecha Exp.', 'Fe. Ultimo cobro'}  # en la cartera van como DD/MM/AAAA
NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', 'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}


def col(ref):
    n = 0
    for ch in re.match(r'[A-Z]+', ref).group(0): n = n * 26 + ord(ch) - 64
    return n - 1


def primera_hoja(ruta):
    z = zipfile.ZipFile(ruta); nombres = z.namelist()
    if sum(i.file_size for i in z.infolist()) > 300_000_000: raise SystemExit('archivo demasiado grande: ' + os.path.basename(ruta))
    ss = []
    if 'xl/sharedStrings.xml' in nombres:
        for si in ET.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si', NS): ss.append(''.join(t.text or '' for t in si.iter('{%s}t' % NS['m'])))
    wb = ET.fromstring(z.read('xl/workbook.xml')); rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
    destino = {r.get('Id'): r.get('Target') for r in rels}
    sh = wb.find('m:sheets', NS)[0]; t = destino[sh.get('{%s}id' % NS['r'])]; t = t.lstrip('/') if t.startswith('/') else 'xl/' + t
    filas = []
    for row in ET.fromstring(z.read(t)).iter('{%s}row' % NS['m']):
        f = []
        for c in row.findall('m:c', NS):
            i = col(c.get('r')) if c.get('r') else len(f); v = c.find('m:v', NS); tipo = c.get('t')
            if tipo == 's' and v is not None: val = ss[int(v.text)]
            elif tipo == 'inlineStr': val = ''.join(x.text or '' for x in c.iter('{%s}t' % NS['m']))
            else: val = v.text if v is not None else ''
            while len(f) < i: f.append('')
            f.append(val)
        filas.append(f)
    return filas


def limpio(k, v, tipo):
    v = str(v).strip()
    if re.fullmatch(r'-?\d+\.0', v): v = v[:-2]                       # 31.0 -> 31
    if tipo == 'cartera' and k in FECHAS_DMA and re.fullmatch(r'\d{4,6}(\.\d+)?', v):   # fecha guardada como número de Excel
        v = (datetime.date(1899, 12, 30) + datetime.timedelta(days=int(float(v)))).strftime('%d/%m/%Y')
    return v


def tipo_de(nombre):
    n = nombre.lower()
    return next((t for patron, t in TIPOS if re.search(patron, n)), None)


def llave(crm):
    patron = r"createClient\('" + re.escape(PROYECTO) + r"', '([^']+)'"
    aqui = os.path.dirname(os.path.abspath(__file__))
    for ruta in [crm, os.path.join(aqui, '..', 'crm', 'index.html')]:
        if ruta and os.path.exists(ruta):
            m = re.search(patron, open(ruta, encoding='utf8').read())
            if m: return m.group(1)
    with urllib.request.urlopen(urllib.request.Request('https://veraseguros.com/crm/', headers={'user-agent': 'sura-portal'}), timeout=30) as x:
        m = re.search(patron, x.read().decode('utf8', 'replace'))
    if not m: raise SystemExit('no encontré la llave pública del CRM; pasa --crm ruta/crm/index.html')
    return m.group(1)


def main():
    args = sys.argv[1:]; opc = {}
    for o in ('--fecha', '--crm'):
        if o in args: i = args.index(o); opc[o] = args[i + 1]; del args[i:i + 2]
    solo_subir = '--solo-subir' in args; args = [a for a in args if a != '--solo-subir']
    if not args: raise SystemExit(__doc__ or 'uso: sura_portal.py <carpeta o archivos .xlsx> [--fecha AAAA-MM-DD] [--crm index.html] [--solo-subir]')
    archivos = []
    for a in args:
        archivos += sorted(os.path.join(a, n) for n in os.listdir(a) if n.lower().endswith('.xlsx') and not n.startswith('~')) if os.path.isdir(a) else [a]
    ficha = open(os.path.expanduser('~/vera-ia/.puente'), encoding='utf8').read().strip(); k = llave(opc.get('--crm'))

    def rpc(fn, cuerpo):
        r = urllib.request.Request(PROYECTO + '/rest/v1/rpc/' + fn, data=json.dumps(cuerpo).encode(), method='POST',
                                   headers={'content-type': 'application/json', 'apikey': k, 'authorization': 'Bearer ' + k})
        try:
            with urllib.request.urlopen(r, timeout=120) as x: return json.loads(x.read())
        except urllib.error.HTTPError as e:
            raise SystemExit('%s rechazado: %s %s' % (fn, e.code, e.read().decode('utf8', 'replace')[:300].replace(ficha, '***')))

    subidos = 0
    for ruta in archivos:
        nombre = os.path.basename(ruta); tipo = tipo_de(nombre)
        if not tipo: print('no lo reconozco, lo dejo:', nombre); continue
        filas = primera_hoja(ruta); cab = [str(c).strip() for c in filas[0]]
        datos = [{c: limpio(c, v, tipo) for c, v in zip(cab, f) if c and c not in FUERA and str(v).strip() != ''} for f in filas[1:]]
        datos = [d for d in datos if d]
        if not datos: print('vacío, lo dejo:', nombre); continue
        fecha = opc.get('--fecha') or datetime.date.fromtimestamp(os.path.getmtime(ruta)).isoformat()
        carga = None
        for i in range(0, len(datos), 500):
            carga = rpc('sura_cargar', {'p_ficha': ficha, 'p_tipo': tipo, 'p_informe': fecha, 'p_archivo': nombre, 'p_filas': datos[i:i + 500], 'p_carga': carga})
        print('subido · %s · %s · %d filas · carga %s' % (tipo, fecha, len(datos), carga)); subidos += 1
    if not subidos: raise SystemExit('no había informes de SURA para subir')
    if solo_subir: return
    r = rpc('sura_cerrar', {'p_ficha': ficha})
    car = r.get('cartera') or {}
    if isinstance(car.get('recibos_sin_poliza'), list): car['recibos_sin_poliza'] = len(car['recibos_sin_poliza'])  # solo la cuenta
    print(json.dumps(r, ensure_ascii=False, indent=1))


def demo():
    assert tipo_de('Detalle_Cartera_Edad_Export_30_12_2026.xlsx') == 'cartera' and tipo_de('202601-3S-CarteraPersonas.xlsx') == 'cartera'
    assert tipo_de('POLIZAS-NO_RENOVADAS-10146-x.xlsx') == 'polizas_no_renovadas' and tipo_de('POLIZAS-VIGENTES-10146-x.xlsx') == 'polizas_vigentes'
    assert tipo_de('CLIENTES-10146-x.xlsx') == 'clientes' and tipo_de('otra cosa.xlsx') is None
    assert limpio('Días Cartera', '31.0', 'cartera') == '31' and limpio('Fe. Pago Max', '46386', 'cartera') == '30/12/2026'
    assert limpio('Fe. Pago Max', '30/12/2026', 'cartera') == '30/12/2026' and limpio('Póliza', '46386', 'cartera') == '46386' and col('AB12') == 27
    print('ok')


if __name__ == '__main__':
    demo() if sys.argv[1:] == ['--demo'] else main()

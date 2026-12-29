"""Baixa as taxas do Tesouro Direto (Tesouro Transparente) e grava titulos.json."""
import csv, io, json, sys, urllib.request
from datetime import datetime, date

URL = 'https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/precotaxatesourodireto.csv'

def montar(texto, hoje):
    num = lambda s: float(s.replace('.', '').replace(',', '.') or 0)
    dia = lambda s: datetime.strptime(s, '%d/%m/%Y').date()
    linhas = list(csv.DictReader(io.StringIO(texto), delimiter=';'))
    base = max(dia(l['Data Base']) for l in linhas)
    t = [{'nome': l['Tipo Titulo'], 'venc': dia(l['Data Vencimento']).isoformat(),
          'taxa': num(l['Taxa Compra Manha']), 'pu': num(l['PU Compra Manha'])}
         for l in linhas if dia(l['Data Base']) == base and dia(l['Data Vencimento']) > hoje]
    if not t:
        sys.exit('Nenhum titulo encontrado; titulos.json foi mantido.')
    return {'data': base.isoformat(), 'titulos': sorted(t, key=lambda x: (x['nome'], x['venc']))}

if __name__ == '__main__':
    req = urllib.request.Request(URL, headers={'User-Agent': 'Mozilla/5.0'})
    texto = urllib.request.urlopen(req, timeout=300).read().decode('latin-1')
    with open('titulos.json', 'w', encoding='utf-8') as f:
        json.dump(montar(texto, date.today()), f, ensure_ascii=False)

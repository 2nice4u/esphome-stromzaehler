#!/usr/bin/env python3
"""Sammelt die Einträge (Domäne, Name, Auswahl-Optionen) aus den YAML-Paketen der WT32-Firmware für die Demo.
Aufruf: python3 demo/entitaeten.py > demo/entitaeten.json  (läuft auch in .github/workflows/demo.yml)"""
import json, os, sys, yaml

WURZEL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOMAENEN = {'sensor', 'binary_sensor', 'text_sensor', 'switch', 'select', 'number', 'button', 'text', 'update'}

class Lader(yaml.SafeLoader):
    pass
def _tag(loader, suffix, node):
    if isinstance(node, yaml.ScalarNode):
        v = loader.construct_scalar(node)
        return {'__include__': v} if suffix == 'include' else ('__remove__' if suffix == 'remove' else v)
    if isinstance(node, yaml.SequenceNode):
        return loader.construct_sequence(node, deep=True)
    return loader.construct_mapping(node, deep=True)
Lader.add_multi_constructor('!', _tag)

def laden(pfad, gesehen):
    pfad = os.path.normpath(pfad)
    if pfad in gesehen or not os.path.exists(pfad):
        return []
    gesehen.add(pfad)
    with open(pfad, encoding='utf-8') as f:
        doc = yaml.load(f, Loader=Lader) or {}
    docs = [doc]
    for v in (doc.get('packages') or {}).values():
        if isinstance(v, dict) and '__include__' in v:
            docs += laden(os.path.join(os.path.dirname(pfad), v['__include__']), gesehen)
    return docs

def sammeln(dateien):
    gesehen, liste, namen = set(), [], set()
    for d in dateien:
        for doc in laden(os.path.join(WURZEL, d), gesehen):
            for dom in DOMAENEN:
                eintraege = []
                for e in doc.get(dom) or []:
                    if not isinstance(e, dict):
                        continue
                    eintraege.append(e)
                    # verschachtelte Einträge, z. B. sht4x: temperature: {name: …}, debug: free: {name: …}
                    eintraege += [v for v in e.values() if isinstance(v, dict) and isinstance(v.get('name'), str)]
                for e in eintraege:
                    if not isinstance(e.get('name'), str):   # interne zählen mit (das Dashboard sieht sie per include_internal)
                        continue
                    if e['name'] in namen:
                        continue
                    namen.add(e['name'])
                    x = {'d': dom, 'n': e['name']}
                    if dom == 'select' and isinstance(e.get('options'), list):
                        x['o'] = [str(o) for o in e['options']]
                    liste.append(x)
    return liste

liste = sammeln(['firmware/stromzaehler-wt32-eth01.yaml', 'pakete/klima.yaml', 'pakete/wlan-einrichtung.yaml'])
# Einträge, die die Ortsnetz-Komponente selbst anlegt
for d, n in [('switch', 'Ortsnetz senden'), ('switch', 'Ortsnetz Testmodus'), ('switch', 'Ortsnetz Statistik senden'),
             ('button', 'Ortsnetz jetzt senden'), ('text', 'Ortsnetz Standort'), ('text', 'Ortsnetz Zählermodell'),
             ('text_sensor', 'Ortsnetz Status'), ('text_sensor', 'Ortsnetz Konfiguration'), ('text_sensor', 'Ortsnetz letzte Übertragung'),
             ('text_sensor', 'Ortsnetz Ampel'), ('text_sensor', 'Ortsnetz Speicherempfehlung')]:
    liste.append({'d': d, 'n': n})
liste.append({'d': 'select', 'n': 'Ortsnetz Standort-Genauigkeit', 'o': ['2 Stellen', '3 Stellen', '4 Stellen', '5 Stellen']})
for n in ['Ortsnetz Spannung L1', 'Ortsnetz Spannung L2', 'Ortsnetz Spannung L3', 'Ortsnetz Netzfrequenz', 'Ortsnetz Netzleistung', 'Ortsnetz Akku-Ladestand']:
    liste.append({'d': 'select', 'n': n, 'o': ['– keiner –', 'Spannung L1', 'Spannung L2', 'Spannung L3', 'Netzfrequenz', 'Leistung gesamt']})
json.dump(liste, sys.stdout, ensure_ascii=False, indent=0)

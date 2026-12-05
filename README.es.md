# L-IA Context Graph (`lia-context-graph`)

[English](README.md) | **Español**

![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)
![Relate by Neo4j](https://img.shields.io/badge/Relate%20by%20Neo4j-Embedded%20Graph-008CC1?logo=neo4j&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115%2B-009688?logo=fastapi&logoColor=white)
![Three.js](https://img.shields.io/badge/3D%20HUD-Three.js%20%2F%203d--force--graph-22D3EE)
![License](https://img.shields.io/badge/License-MIT-10B981)

Motor embebido de **memoria episódica y relacional** construido sobre **Relate by Neo4j** (`relate-db`) en un único archivo local portátil (`data/lia_graph.rl`). Diseñado para dotar al ecosistema del asistente híbrido **L-IA** (y a proyectos multi-repositorio) de contexto estructural persistente, análisis de impacto y trazabilidad de decisiones arquitectónicas para el Hackathon de Relate by Neo4j.

---

## Tabla de contenidos

- [Características principales](#características-principales)
- [Arquitectura y estructura del proyecto](#arquitectura-y-estructura-del-proyecto)
- [Modelo de datos del grafo](#modelo-de-datos-del-grafo)
- [Requisitos previos y stack tecnológico](#requisitos-previos-y-stack-tecnológico)
- [Instalación y puesta en marcha](#instalación-y-puesta-en-marcha)
- [Uso del HUD 3D y controles](#uso-del-hud-3d-y-controles)
- [Referencia de la API REST](#referencia-de-la-api-rest)
- [Integración en vivo con L-IA](#integración-en-vivo-con-l-ia-cliente-externo-de-asistente-de-ia)
- [Uso programático en Python](#uso-programático-en-python)
- [Pruebas automatizadas](#pruebas-automatizadas)
- [Licencia y autor](#licencia-y-autor)

---

## Características principales

- **Persistencia embebida en archivo único (`data/lia_graph.rl`)**: opera sin contenedores Docker ni servidores Neo4j externos. Garantiza escritura idempotente mediante cláusulas Cypher `MERGE` y concurrencia segura con `threading.Lock`.
- **Ingesta automática de historial Git (`src/git_ingestor.py`)**: extrae ramas, commits, marcas de tiempo y archivos modificados desde repositorios locales reales, filtrando artefactos y ruido (`__pycache__`, `node_modules`, `venv`, `.git`, `.pyc`, `.onnx`, `.rl`, `.sqlite3`, binarios y multimedia).
- **Ciclo de vida de decisiones arquitectónicas (`[:SUPERSEDES]`)**: permite evolucionar decisiones técnicas sin perder historial ni generar contradicciones. Una decisión reemplazada pasa a `status = 'superseded'`, queda excluida de los guardrails activos y del contexto para LLMs, pero conserva la relación `(:Decision)-[:SUPERSEDES {reason, created_at}]->(:Decision)` en el grafo completo.
- **Análisis 2-Hop Blast Radius y Hotspots**: calcula en dos saltos qué archivos han sido históricamente co-modificados en los mismos commits (*co-occurrence*) junto con las decisiones activas que protegen a un archivo, además de rankear los archivos más críticos (*hotspots*) por repositorio.
- **Contexto compacto para LLMs (`< 200` tokens)**: `build_prompt_context()` genera bloques bilingües (`en` / `es`) concisos y acotados para preservar margen dentro de ventanas `num_ctx=4096` en modelos locales con **6 GB de VRAM** (por ejemplo, Gemma 2 9B sobre Ollama).
- **HUD 3D espacial interactivo**: visualizador WebGL con Three.js, `3d-force-graph` y `UnrealBloomPass`, con navegación recursiva por niveles, inspector lateral, selector rápido de archivos, cambio de idioma **EN/ES** y **Explorador Cypher de solo lectura**.

---

## Arquitectura y estructura del proyecto

```text
lia-context-graph/
├── data/
│   └── lia_graph.rl              # Base de datos embebida Relate by Neo4j (pre-poblada)
├── src/
│   ├── graph_engine.py           # Motor ContextGraphEngine (Cypher, Blast Radius, Hotspots, LLM context)
│   ├── git_ingestor.py           # Ingestor de commits reales de Git y filtro de archivos de código
│   └── seed_demo.py              # Descubrimiento multi-repo y carga inicial de decisiones + [:SUPERSEDES]
├── web/
│   ├── app.py                    # Servidor FastAPI (puerto 8090) y endpoints REST / Cypher
│   ├── index.html                # Estructura HTML del HUD 3D y panel inspector
│   └── static/
│       ├── app.js                # Controlador principal ForceGraph3D, cámara orbital, HUD y llamadas API
│       ├── config.js             # Paleta por rol, subsistemas virtuales de L-IA y diccionario I18N (EN/ES)
│       ├── graph_tree.js         # Proyección jerárquica pura (Nivel 0 y expansión recursiva de carpetas)
│       ├── space_fx.js           # Geometrías poliédricas morphing, filamentos curvos, cometas y domo espacial
│       └── style.css             # Estilos dark-HUD, badges de filtro, acordeones y estados de decisión
├── tests/
│   └── test_graph_engine.py      # Suite de 7 pruebas unitarias y de integración con pytest
├── requirements.txt              # Dependencias Python del proyecto
├── LICENSE                       # Licencia MIT
└── README.md                     # Documentación del proyecto
```

### Rol de cada módulo

- **`src/graph_engine.py` (`ContextGraphEngine`)**: encapsula la conexión `relate.connect(...)`, el bloqueo por hilo (`threading.Lock`), la creación idempotente de sesiones, repositorios, carpetas, commits, archivos y decisiones, la evolución con `supersede_decision()`, las consultas de `get_file_impact()`, `get_file_hotspots()`, `get_blast_radius()`, `build_prompt_context()` y la exportación completa `export_full_graph()`.
- **`src/git_ingestor.py`**: ejecuta comandos `git` locales (`rev-parse`, `log`, `show --name-only`) para registrar commits reales en el grafo, filtrando rutas irrelevantes mediante `is_clean_source_file()`.
- **`src/seed_demo.py`**: descubre repositorios locales disponibles, ingiere su historial de commits y siembra decisiones arquitectónicas reales junto con un caso demostrado de evolución mediante `[:SUPERSEDES]`.
- **`web/app.py`**: expone la interfaz web y la API REST sobre FastAPI en `http://127.0.0.1:8090`.
- **`web/static/*`**: frontend modular en JavaScript (ES Modules) sin paso de compilación, encargado del grafo 3D, las órbitas, los filamentos Bézier recortados al radio del nodo, los cometas sinápticos y el inspector.

---

## Modelo de datos del grafo

El esquema relacional almacenado en Relate modela el vínculo entre sesiones de trabajo, repositorios, jerarquía de carpetas, historial de commits y guardrails arquitectónicos:

```mermaid
flowchart LR
    S(["Session"]) -->|WORKS_ON| R(["Repository"])
    S -->|RECORDED| C(["Commit"])
    S -->|MADE_DECISION| D(["Decision"])
    C -->|IN_REPO| R
    C -->|MODIFIED| F(["File"])
    F -->|IN_FOLDER| FLD(["Folder"])
    F -->|BELONGS_TO| R
    FLD -->|BELONGS_TO| R
    D -->|APPLIES_TO| F
    D -->|SUPERSEDES| D2(["Decision anterior"])
```

### Nodos y propiedades principales

| Nodo | Clave identificadora | Propiedades destacadas |
| :--- | :--- | :--- |
| `Session` | `id` | `title`, `goal`, `started_at` |
| `Repository` | `name` | `branch` |
| `Folder` | `id` (`repo:ruta`) | `name`, `path`, `repo` |
| `Commit` | `hash` | `message`, `timestamp` |
| `File` | `path` | `extension` |
| `Decision` | `id` | `title`, `rationale`, `status` (`active` \| `superseded`), `created_at`, `superseded_by`, `superseded_reason`, `superseded_at` |

### Grafo pre-poblado incluido (`data/lia_graph.rl`)

El repositorio ya incluye un archivo `data/lia_graph.rl` listo para explorar el HUD sin pasos adicionales:

- **610 nodos**: `319` `File`, `188` `Folder`, `77` `Commit`, `13` `Decision`, `7` `Session` y `6` `Repository`.
- **1,129 relaciones**: `495` `MODIFIED`, `324` `IN_FOLDER`, `188` `BELONGS_TO`, `77` `RECORDED`, `25` `APPLIES_TO`, `13` `MADE_DECISION`, `6` `WORKS_ON` y `1` `SUPERSEDES`.
- **6 repositorios indexados**: `lia-context-graph`, `L-IA`, `sistema-bastones`, `MyProject1`, `Landig Page Profesional` y `Factura VF`.

---

## Requisitos previos y stack tecnológico

- **Python 3.10 o superior** (el código utiliza anotaciones de unión PEP 604 como `dict | None` y `str | None`; verificado con Python 3.10.6).
- **Git** instalado y accesible en `PATH` (necesario si se ejecuta `src/git_ingestor.py` o `src/seed_demo.py`).
- **Navegador moderno con WebGL** y acceso a internet al abrir el HUD 3D, ya que el frontend importa `three@0.187.0` y `3d-force-graph@1.76.0` desde `https://esm.sh` y las tipografías `Inter` y `JetBrains Mono` desde Google Fonts (no requiere Node.js ni bundler).

### Dependencias Python (`requirements.txt`)

- `relate-db>=1.5.0` — Motor de grafos embebido Relate by Neo4j.
- `fastapi>=0.115.0` — Servidor API REST y entrega de archivos estáticos.
- `uvicorn>=0.32.0` — Servidor ASGI para ejecutar FastAPI.
- `pytest>=8.0.0` — Ejecución de pruebas automatizadas.

---

## Instalación y puesta en marcha

### 1. Clonar el repositorio

```bash
git clone https://github.com/Alej673/lia-context-graph.git
cd lia-context-graph
```

### 2. Crear y activar un entorno virtual

**En Windows (PowerShell):**

```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
```

**En Linux / macOS:**

```bash
python3 -m venv venv
source venv/bin/activate
```

### 3. Instalar dependencias

```bash
pip install -r requirements.txt
```

### 4. (Opcional) Poblar o actualizar el grafo en `data/lia_graph.rl`

> [!NOTE]
> El archivo `data/lia_graph.rl` incluido ya contiene el grafo pre-poblado. Puedes pasar directamente al paso 5 si solo deseas iniciar el visualizador y consultar la API.

- **Ejecutar el sembrador completo (`src/seed_demo.py`)**:

  ```bash
  python src/seed_demo.py
  ```

  Este script ingiere automáticamente el repositorio actual (`lia-context-graph`) e intenta descubrir otros repositorios locales si existen en tu máquina (omitiendo de forma segura los que no estén presentes). Puedes indicar rutas personalizadas mediante variables de entorno:

  | Variable de entorno | Repositorio asociado |
  | :--- | :--- |
  | `LIA_REPO_PATH` | Repositorio principal de L-IA |
  | `BASTONES_REPO_PATH` | `sistema-bastones` |
  | `UE5_REPO_PATH` | `MyProject1` (UE5.7 C++) |
  | `PORTFOLIO_REPO_PATH` | `Landig Page Profesional` |
  | `NOTAS_REPO_PATH` | `Factura VF` |

- **Ingerir únicamente el repositorio actual (`src/git_ingestor.py`)**:

  ```bash
  python src/git_ingestor.py
  ```

### 5. Iniciar el servidor web y abrir el HUD 3D

```bash
python web/app.py
```

También puedes iniciarlo directamente con `uvicorn`:

```bash
uvicorn app:app --app-dir web --host 127.0.0.1 --port 8090 --reload
```

Abre tu navegador en:

```text
http://127.0.0.1:8090
```

> [!TIP]
> El servidor está aislado intencionalmente en el puerto **`8090`** para evitar colisiones con otros servicios locales de FastAPI o Laravel que suelen ejecutarse en el puerto `8000`.

---

## Uso del HUD 3D y controles

El visualizador organiza el grafo en una constelación jerárquica navegable por niveles:

1. **Nivel 0 (`L-IA Ecosystem`)**: muestra el nodo central `L-IA`, los repositorios indexados y los tres subsistemas cognitivos virtuales del ecosistema (`ChromaDB Vector RAG`, `Hybrid Semáforo Router` y `Go System Sensors`).
2. **Nivel 1 (Repositorio o Subsistema)**: al entrar en un repositorio, muestra sus carpetas de primer nivel, archivos en la raíz, enlaces laterales `COUPLED` (co-ocurrencia por commit o decisión), nodos `Decision` y vínculos de evolución `SUPERSEDES`.
3. **Nivel N (Carpetas recursivas)**: permite descender por subcarpetas arbitrarias inspeccionando archivos individuales y sus guardrails.

### Controles disponibles

| Acción / Control | Comportamiento |
| :--- | :--- |
| **Clic en un nodo** | Selecciona el nodo, dispara pulsos sinápticos en sus conexiones, enfoca la cámara y carga su información (o **2-Hop Blast Radius** si es un `File`, o estado `ACTIVE GUARDRAIL` / `SUPERSEDED` si es una `Decision`). |
| **Doble clic en un nodo navegable** | Desciende al siguiente nivel (`Repository`, `Subsystem` o `Folder` con icono orbital). |
| **Doble clic en el fondo / `← Volver` / `Esc`** | Sube un nivel en la pila de navegación; también puedes saltar directamente usando la barra de **breadcrumbs**. |
| **Botón `Fit`** | Reencuadra la cámara a la vista general de la constelación actual. |
| **Botón `EN` / `ES`** | Cambia dinámicamente el idioma del HUD, del inspector y del bloque de contexto LLM generado. |
| **Badges superiores** | Filtran por tipo de nodo (`Core`, `Repository`, `Subsystem`, `Folder`, `File`, `Decision`) presentes en el nivel activo. |
| **Selector rápido de archivo** | Aparece en el panel derecho cuando hay nodos `File` visibles para saltar directo a su Blast Radius y contexto LLM. |
| **Acordeón `LLM Prompt Context Output`** | Muestra el contexto compacto generado en tiempo real por `/api/context/{repo_name}`. |
| **Acordeón `Live Cypher Explorer`** | Incluye 3 consultas predefinidas y permite ejecutar consultas Cypher personalizadas de solo lectura contra `data/lia_graph.rl`. |

---

## Referencia de la API REST

Todos los endpoints corren por defecto en `http://127.0.0.1:8090`:

| Método | Ruta | Descripción |
| :--- | :--- | :--- |
| `GET` | `/` | Sirve la interfaz web `web/index.html` del HUD 3D. |
| `GET` | `/api/graph` | Exporta todos los nodos y relaciones del grafo (`{ "nodes": [...], "links": [...] }`), incluyendo estado e historial `SUPERSEDES`. |
| `GET` | `/api/context/{repo_name}` | Parámetros opcionales: `focus_file` y `lang` (`en` \| `es`). Devuelve `prompt_context`, `hotspots` y `blast_radius`. |
| `POST` | `/api/context/batch` | Recibe `{ "repo_name": "L-IA", "files": [...], "lang": "es" }`. Consulta hasta 4 archivos únicos y devuelve el contexto combinado (recortado a 1050 caracteres). |
| `POST` | `/api/session/trace` | Registra una sesión y vincula archivos tocados (`TOUCHED` / `CONTAINS`) desde un cliente externo. Body: `{ "session_id", "title", "repo_name", "files", "decision_id", "decision_title", "decision_rationale", "supersedes_id" }`. |
| `POST` | `/api/cypher` | Ejecuta una consulta Cypher de **solo lectura** (`{ "query": "MATCH ..." }`). Bloquea `CREATE`, `MERGE`, `DELETE`, `DETACH`, `SET`, `REMOVE` y `DROP` con HTTP `400`. |

### Ejemplos rápidos con `curl`

```bash
# Obtener contexto compacto y Blast Radius para un archivo
curl "http://127.0.0.1:8090/api/context/lia-context-graph?focus_file=src/graph_engine.py&lang=es"

# Obtener contexto en lote para varios archivos
curl -X POST "http://127.0.0.1:8090/api/context/batch" \
  -H "Content-Type: application/json" \
  -d "{\"repo_name\":\"lia-context-graph\",\"files\":[\"src/graph_engine.py\",\"web/app.py\"],\"lang\":\"es\"}"

# Ejecutar una consulta Cypher de solo lectura
curl -X POST "http://127.0.0.1:8090/api/cypher" \
  -H "Content-Type: application/json" \
  -d "{\"query\":\"MATCH (d:Decision)-[:APPLIES_TO]->(f:File) RETURN d.title AS decision, f.path AS file LIMIT 5\"}"
```

---

## Integración en vivo con L-IA (cliente externo de asistente de IA)

`lia-context-graph` es completamente independiente y **no requiere ninguna clave de API de terceros** para ejecutar el motor de grafos, el explorador Cypher o el HUD 3D. Además, funciona como la capa de memoria estructural embebida de **[L-IA](https://github.com/Alej673/L-IA)**, un asistente de IA de escritorio híbrido local/nube preexistente (iniciado en mayo de 2026), usado aquí como cliente de integración en vivo.

### Cómo funciona el puente HTTP desacoplado

1. **Aislamiento sin dependencias:** `L-IA` nunca importa `relate-db` directamente en su propio entorno virtual (lo que evita la contención por bloqueo del archivo único en Windows y mantiene ligera la CI). En su lugar, `L-IA` levanta `lia-context-graph` en `127.0.0.1:8090` al arrancar y se comunica por HTTP sobre localhost.
2. **Recuperación estructural en menos de un segundo (`POST /api/context/batch`):** cuando el prompt del usuario o el status/diff de Git referencian rutas de archivos de código, `L-IA` consulta `/api/context/batch` con un timeout estricto de `1.0s`, un circuit breaker en memoria de `15s` y un presupuesto de `1,100` caracteres (`< 250` tokens). Esto preserva la inferencia local en **Gemma 2 (Ollama, 6 GB de VRAM)** sin escalar innecesariamente a la nube.
3. **Memoria episódica no bloqueante (`POST /api/session/trace`):** tras generar una respuesta, `L-IA` lanza un hilo daemon en segundo plano para registrar trazas `(:Session)-[:TOUCHED]->(:File)` en `data/lia_graph.rl` sin añadir latencia al streaming de tokens.

### Contratos de payload del puente

| Endpoint | Cuerpo de la petición (JSON) | Respuesta / Comportamiento |
| :--- | :--- | :--- |
| `POST /api/context/batch` | `{"repo_name": "L-IA", "files": ["core/cerebro.py"], "lang": "es"}` | Devuelve el blast radius combinado de 2 saltos, las decisiones activas (`status = 'active'`) y un bloque de prompt compacto de `< 250` tokens (`prompt_context`). |
| `POST /api/session/trace` | `{"session_id": "lia_<uuid>", "title": "...", "repo_name": "L-IA", "files": ["core/cerebro.py"]}` | Hace merge idempotente de `(:Session)` y vincula `[:TOUCHED]` a cada `(:File)` (y `[:CONTAINS]` a `(:Repository)`). |

---

## Uso programático en Python

```python
import sys
from pathlib import Path

sys.path.insert(0, str(Path("src").resolve()))
from graph_engine import ContextGraphEngine

engine = ContextGraphEngine("data/lia_graph.rl")

engine.register_session("sess_demo", "Refactor de arquitectura", "Validar guardrails")
engine.link_session_repo("sess_demo", "mi-repo", branch="main")

engine.record_commit(
    session_id="sess_demo",
    repo_name="mi-repo",
    commit_hash="a1b2c3d",
    message="feat: separar enrutador y motor",
    timestamp="2026-12-05T12:00:00+00:00",
    files=["src/router.py", "src/engine.py"],
)

engine.record_decision(
    decision_id="dec_v1",
    session_id="sess_demo",
    title="Enrutamiento local síncrono",
    rationale="Versión inicial monolítica",
    target_files=["src/router.py"],
)

engine.supersede_decision(
    old_decision_id="dec_v1",
    new_decision_id="dec_v2",
    session_id="sess_demo",
    title="Enrutamiento híbrido Semáforo",
    rationale="Equilibra inferencia local y nube sin saturar VRAM",
    reason="Evita cuellos de botella en inferencia local",
    target_files=["src/router.py", "src/engine.py"],
)

print(engine.get_blast_radius("src/router.py"))
print(engine.build_prompt_context("mi-repo", focus_file="src/router.py", lang="es"))

engine.close()
```

---

## Pruebas automatizadas

La suite en [`tests/test_graph_engine.py`](tests/test_graph_engine.py) valida el motor sobre bases temporales aisladas con `pytest`:

```bash
pytest -v
```

En Windows (sin activar el entorno virtual):

```powershell
.\venv\Scripts\pytest.exe -v
```

Casos cubiertos (7 pruebas):

1. `test_merge_idempotency`: verifica que re-ingestar sesiones, commits y archivos idénticos no duplica nodos.
2. `test_disk_persistence_across_reconnections`: valida la persistencia en disco de archivos `.rl` tras cerrar y reabrir la conexión.
3. `test_blast_radius_two_hop_cooccurrence`: comprueba el cálculo de archivos co-modificados y guardrails activos en 2 saltos.
4. `test_file_hotspots_ranking`: verifica el ordenamiento de archivos críticos por frecuencia de commits y decisiones.
5. `test_build_prompt_context_compact_and_bilingual`: asegura el formato bilingüe (`en` / `es`) y el presupuesto compacto de palabras para LLMs locales.
6. `test_git_ingestor_filters_noise_files`: confirma la ingesta de repositorios Git reales ignorando `.pyc` y `__pycache__`.
7. `test_supersede_decision_lifecycle`: valida que las decisiones reemplazadas se excluyan del Blast Radius y del contexto LLM mientras permanecen auditables mediante `[:SUPERSEDES]` en `export_full_graph()`.

---

## Licencia y autor

Distribuido bajo la licencia **MIT**. Consulta el archivo [`LICENSE`](LICENSE) para más información.

Copyright © 2026 **Alejandro Larco**.
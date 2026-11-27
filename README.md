# OtelaxWisdom Core ⚖️ 🧠 - Ecosistema Forense Inteligente & Red de Conocimiento Jurídico RAG

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Desarrollado por Otelax Dev](https://img.shields.io/badge/Desarrollado%20por-Otelax%20Dev-amber.svg)](https://github.com/FUDAPY)
[![Node.js](https://img.shields.io/badge/Node.js-20%20LTS-green.svg)](https://nodejs.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%20%2B%20pgvector-blue.svg)](https://github.com/pgvector/pgvector)
[![Neo4j](https://img.shields.io/badge/Neo4j-5%20Graph-orange.svg)](https://neo4j.com/)
[![FreeLLMAPI](https://img.shields.io/badge/AI%20Engine-FreeLLMAPI-purple.svg)](https://github.com/tashfeenahmed/freellmapi)
[![Next.js](https://img.shields.io/badge/Next.js-14%20App%20Router-black.svg)](https://nextjs.org/)

---

## 🇪🇸 Español

### 1. Visión y Propósito
**OtelaxWisdom-Core** es una plataforma forense jurídica de código abierto diseñada para resolver la fragmentación del marco legal paraguayo. Combina recuperación aumentada por generación (**RAG**) sobre vectores semánticos con un **Grafo de Conocimiento Normativo** que mapea de forma explícita las relaciones de vigencia: derogaciones, modificaciones y concordancias entre leyes, decretos y sentencias judiciales de la CSJ y la BACN.

Incorpora **FreeLLMAPI** como motor unificado de IA (operativo sin claves de terceros con proveedores gratuitos integrados como OVH, Kilo y AI Horde) y un **sistema de autenticación JWT obligatorio** con pantalla de login institucional en tema claro.

### 2. Arquitectura del Sistema
- **Motor de IA Unificado:** FreeLLMAPI en contenedor interno, comunicación estándar OpenAI (`/v1/chat/completions`) con modelos `auto` y `auto:fast`.
- **Autenticación y Seguridad:** JWT con cookies HttpOnly, contraseñas hasheadas con `bcryptjs` (coste 10), protección contra fuerza bruta y seed de administrador inicial idempotente desde `.env`.
- **Base de Datos Vectorial:** PostgreSQL 16 con extensión `pgvector` e indexación HNSW para búsqueda por similitud de coseno.
- **Base de Datos de Grafos:** Neo4j 5 (Community) modelando nodos (`Normativa`, `Articulo`, `Sentencia`) y aristas relacionales (`DEROGA`, `MODIFICA`, `REGLAMENTA`).
- **Pipeline de Ingesta & Scrapers:** Extractor automatizado para la BACN y la CSJ con control estricto de tasa (`RateLimiter`) y chunking por artículos mediante expresiones regulares especializadas.
- **Frontend Interactivo:** Next.js (App Router) y vistas web integradas con visualización de topología bidimensional interactiva vía `react-force-graph-2d`, panel lateral forense en tiempo real y badge de salud de FreeLLMAPI.

### 3. Puesta en Marcha Rápida

#### Requisitos
- Docker y Docker Compose (v2.20+)
- Git

#### Despliegue con Docker Compose
```bash
# 1. Clonar el repositorio
git clone https://github.com/FUDAPY/OtelaxWisdom.git
cd OtelaxWisdom

# 2. Configurar variables de entorno seguras
cp .env.example .env
# Editar .env definiendo JWT_SECRET, ADMIN_EMAIL, ADMIN_INITIAL_PASSWORD y contraseñas de BD

# 3. Compilar y levantar la infraestructura
docker-compose up -d --build
```

#### Puertos y Servicios
- **Frontend UI & API RAG:** `http://localhost:3000` (Pantalla de login: `http://localhost:3000/login`)
- **FreeLLMAPI Panel:** `http://localhost:3001`
- **Neo4j Browser:** `http://localhost:7474`
- **PostgreSQL (pgvector):** `localhost:5432`

---

## 🇺🇸 English

### 1. Vision & Purpose
**OtelaxWisdom-Core** is an open-source forensic legal intelligence platform designed to eliminate fragmentation across legal systems. It integrates Retrieval-Augmented Generation (**RAG**) powered by semantic embeddings with a **Legal Knowledge Graph** that tracks normative validity: repeals, amendments, and cross-references between statutes, executive decrees, and Supreme Court rulings.

It features **FreeLLMAPI** as its unified AI gateway (zero-key operational mode out of the box via built-in free providers) and a **mandatory JWT authentication system** with an institutional light-themed login screen.

### 2. Technical Stack
- **Unified AI Gateway:** FreeLLMAPI containerized service communicating via OpenAI `/v1/chat/completions` supporting `auto` and `auto:fast`.
- **Authentication & Security:** JWT in HttpOnly cookies, `bcryptjs` password hashing (cost 10), rate limiting, and idempotent admin seeding via environment variables.
- **Vector Database:** PostgreSQL 16 with `pgvector` extension and HNSW indexing for cosine similarity retrieval.
- **Graph Database:** Neo4j 5 Community modeling legal entities (`Normativa`, `Articulo`, `Sentencia`) and edges (`DEROGA`, `MODIFICA`, `REGLAMENTA`).
- **Scraping & Ingestion Engine:** Node.js workers equipped with adaptive rate limiting and regex-driven article parsing.
- **Split-Screen UI:** Next.js App Router and integrated web views featuring interactive graph visualization via `react-force-graph-2d` coupled with a live forensic RAG query panel and FreeLLMAPI health monitor.

### 3. Quick Start

```bash
git clone https://github.com/FUDAPY/OtelaxWisdom.git
cd OtelaxWisdom
cp .env.example .env
docker-compose up -d --build
```

---

## Licencia / License
Este proyecto está licenciado bajo los términos de la Licencia MIT. Consulta el archivo [LICENSE](LICENSE) para más detalles.

---

## Autoría y Dirección / Authorship
Diseñado y desarrollado por **Giuliano Emanuel María Catella Riveros**, Director General, **Grupo Otelax Holding**.

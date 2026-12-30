from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import sys

import firebase_admin
from firebase_admin import credentials, messaging

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_KEY_PATH = ROOT / "secrets" / "firebase-service-account.json"
DEFAULT_TOPIC = "pronosticos"
ANDROID_CHANNEL_ID = "pronosticos_lpf"


def cargar_credenciales() -> credentials.Base:
    raw_json = os.environ.get("FCM_SERVICE_ACCOUNT_JSON", "").strip()
    if raw_json:
        return credentials.Certificate(json.loads(raw_json))

    key_path = Path(os.environ.get("FCM_CREDENTIALS_PATH", str(DEFAULT_KEY_PATH)))
    if not key_path.exists():
        raise FileNotFoundError(
            f"No se encontro la clave privada en: {key_path}\n"
            "Guardala ahi o defini FCM_CREDENTIALS_PATH / FCM_SERVICE_ACCOUNT_JSON."
        )
    return credentials.Certificate(str(key_path))


def inicializar_app() -> None:
    if not firebase_admin._apps:
        firebase_admin.initialize_app(cargar_credenciales())


def enviar_a_tema(
    titulo: str,
    cuerpo: str,
    tema: str = DEFAULT_TOPIC,
    ruta: str = "",
    dry_run: bool = False,
) -> str:
    inicializar_app()
    data = {"ruta": ruta} if ruta else {}
    mensaje = messaging.Message(
        notification=messaging.Notification(title=titulo, body=cuerpo),
        data=data,
        android=messaging.AndroidConfig(
            priority="high",
            notification=messaging.AndroidNotification(
                channel_id=ANDROID_CHANNEL_ID,
                sound="default",
            ),
        ),
        topic=tema,
    )
    return messaging.send(mensaje, dry_run=dry_run)


def main() -> None:
    parser = argparse.ArgumentParser(description="Enviar notificacion push via FCM.")
    parser.add_argument("titulo", help="Titulo visible en la notificacion.")
    parser.add_argument("cuerpo", help="Texto corto de la notificacion.")
    parser.add_argument("--topic", default=DEFAULT_TOPIC, help="Tema de FCM (por defecto: pronosticos).")
    parser.add_argument("--ruta", default="", help="Seccion opcional para abrir al tocar el aviso.")
    parser.add_argument("--dry-run", action="store_true", help="Valida el envio sin mandarlo.")
    args = parser.parse_args()

    try:
        resp = enviar_a_tema(
            titulo=args.titulo,
            cuerpo=args.cuerpo,
            tema=args.topic,
            ruta=args.ruta,
            dry_run=args.dry_run,
        )
        modo = " (dry-run)" if args.dry_run else ""
        print(f"OK{modo}: mensaje aceptado por FCM -> {resp}")
    except (FileNotFoundError, ValueError, json.JSONDecodeError) as exc:
        print(f"ERROR de configuracion: {exc}", file=sys.stderr)
        sys.exit(1)
    except Exception as exc:
        print(f"ERROR al enviar via FCM: {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
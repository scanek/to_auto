import ipaddress
import os
import time
from collections import defaultdict
from threading import Lock
from fastapi import Request, HTTPException, status


def _load_trusted_proxies() -> list[ipaddress.IPv4Network | ipaddress.IPv6Network]:
    raw = os.getenv("TRUSTED_PROXY_IPS", "").strip()
    networks: list[ipaddress.IPv4Network | ipaddress.IPv6Network] = []
    if not raw:
        return networks
    for entry in raw.split(","):
        item = entry.strip()
        if not item:
            continue
        try:
            networks.append(ipaddress.ip_network(item, strict=False))
        except ValueError:
            continue
    return networks


TRUSTED_PROXIES = _load_trusted_proxies()


def _is_trusted_proxy(host: str) -> bool:
    if not TRUSTED_PROXIES or not host:
        return False
    try:
        addr = ipaddress.ip_address(host)
    except ValueError:
        return False
    return any(addr in net for net in TRUSTED_PROXIES)


class InMemoryRateLimiter:
    def __init__(self):
        self._records = defaultdict(list)
        self._lock = Lock()

    def check(self, key: str, max_requests: int, window_seconds: int, error_message: str = "Слишком много запросов. Пожалуйста, подождите."):
        now = time.time()
        with self._lock:
            # Purge expired timestamps
            timestamps = [t for t in self._records[key] if now - t < window_seconds]
            if len(timestamps) >= max_requests:
                retry_after = int(window_seconds - (now - timestamps[0])) + 1
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"{error_message} Попробуйте снова через {retry_after} сек.",
                    headers={"Retry-After": str(retry_after)}
                )
            timestamps.append(now)
            self._records[key] = timestamps


limiter = InMemoryRateLimiter()


def get_client_ip(request: Request) -> str:
    client_host = request.client.host if request.client else "127.0.0.1"
    if _is_trusted_proxy(client_host):
        forwarded = request.headers.get("X-Forwarded-For")
        if forwarded:
            candidate = forwarded.split(",")[0].strip()
            if candidate:
                return candidate
    return client_host

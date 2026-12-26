import ast
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[2]
APP_ROOT = BACKEND_ROOT / "app"


def _collect_imported_modules(file_path: Path) -> set[str]:
    tree = ast.parse(file_path.read_text(encoding="utf-8"), filename=str(file_path))
    imports: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                imports.add(alias.name)
        elif isinstance(node, ast.ImportFrom) and node.module:
            imports.add(node.module)
    return imports


def test_layer_dependencies_and_zero_gpu_packages() -> None:
    """AC-NFR-03: Enforce strict unidirectional DAG boundaries and zero server-side GPU deps."""
    forbidden_engine_prefixes = ("fastapi", "sqlalchemy", "httpx", "requests", "openai")
    for py_file in (APP_ROOT / "engines").rglob("*.py"):
        imported = _collect_imported_modules(py_file)
        violations = [
            mod
            for mod in imported
            if mod == "app.models"
            or mod.startswith("app.models.")
            or any(mod == p or mod.startswith(f"{p}.") for p in forbidden_engine_prefixes)
        ]
        assert not violations, f"Engine layer violation in {py_file.name}: {violations}"

    forbidden_api_prefixes = ("app.engines", "app.repositories", "sqlalchemy")
    for py_file in (APP_ROOT / "api").rglob("*.py"):
        imported = _collect_imported_modules(py_file)
        violations = [
            mod
            for mod in imported
            if any(mod == p or mod.startswith(f"{p}.") for p in forbidden_api_prefixes)
        ]
        assert not violations, f"API layer violation in {py_file.name}: {violations}"

    forbidden_model_prefixes = ("app.schemas", "app.services", "app.api", "app.engines")
    for py_file in (APP_ROOT / "models").rglob("*.py"):
        imported = _collect_imported_modules(py_file)
        violations = [
            mod
            for mod in imported
            if any(mod == p or mod.startswith(f"{p}.") for p in forbidden_model_prefixes)
        ]
        assert not violations, f"Model layer violation in {py_file.name}: {violations}"

    req_text = (BACKEND_ROOT / "requirements.txt").read_text(encoding="utf-8").lower()
    forbidden_gpu_packages = ("torch", "tensorflow", "mediapipe", "cuda", "onnxruntime-gpu")
    for pkg in forbidden_gpu_packages:
        assert pkg not in req_text, f"Forbidden server-side GPU/ML package found: {pkg}"

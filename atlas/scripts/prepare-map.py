"""Prepare the handbook's registered map frames and local brand artwork."""

from __future__ import annotations

import argparse
from collections.abc import Iterator
from dataclasses import dataclass
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import tempfile
from urllib.parse import urlencode
from urllib.request import urlopen
from xml.sax.saxutils import escape

from PIL import Image, ImageStat
from shapely import coverage_is_valid, set_precision, union_all
from shapely.geometry import MultiPolygon, Polygon, box, shape
from shapely.geometry.base import BaseGeometry

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".scratch" / "map"
ASSETS = ROOT / "public" / "assets"
DEFAULT_KOI = ROOT.parent.parent / (
    "class logo reveal/k56-koi-reveal/Logo nền trong.png"
)
REVISION = "766b6bed79bba92a62e37c52f1f91e8294c7c467"
BOUNDARIES_URL = (
    f"https://raw.githubusercontent.com/truongdinh018/GeoVN/{REVISION}"
    "/data/provinces.geojson"
)
BOUNDARIES_SHA256 = "560fcd939be81080699498eb494ecad5f55b44b44a8a3839936d93d8101df7e9"
CREST_URL = "https://ulis.vnu.edu.vn/files/uploads/2023/08/Logo-CNN-BIG.png"
WMS_URL = "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi"
WMS_LAYER = "BlueMarble_NextGeneration"

BBox = tuple[float, float, float, float]


@dataclass(frozen=True)
class Frame:
    key: str
    label: str
    bbox: BBox
    size: tuple[int, int]

    def point(self, lon: float, lat: float) -> tuple[float, float]:
        west, south, east, north = self.bbox
        width, height = self.size
        return (
            width * (lon - west) / (east - west),
            height * (north - lat) / (north - south),
        )

    def request_url(self) -> str:
        query = urlencode({
            "SERVICE": "WMS", "REQUEST": "GetMap", "VERSION": "1.1.1",
            "LAYERS": WMS_LAYER, "STYLES": "", "SRS": "EPSG:4326",
            "BBOX": ",".join(map(str, self.bbox)),
            "WIDTH": self.size[0], "HEIGHT": self.size[1], "FORMAT": "image/jpeg",
        }, safe=",")
        return f"{WMS_URL}?{query}"


MAINLAND = Frame("vietnam-mainland", "Vietnam mainland and nearshore islands",
                 (101.8, 7.9, 110.0, 23.6), (820, 1570))


def read_source(path: Path, url: str) -> bytes:
    if path.is_file():
        return path.read_bytes()
    with urlopen(url, timeout=45) as response:
        return response.read()


def polygons(geometry: BaseGeometry) -> Iterator[Polygon]:
    if isinstance(geometry, Polygon):
        yield geometry
    elif isinstance(geometry, MultiPolygon):
        yield from geometry.geoms
    else:
        raise ValueError(f"Expected polygon geometry, got {geometry.geom_type}")


def load_provinces() -> tuple[dict[str, str], dict[str, BaseGeometry]]:
    source = CACHE / "provinces.geojson"
    data = read_source(source, BOUNDARIES_URL)
    if sha256(data).hexdigest() != BOUNDARIES_SHA256:
        raise ValueError(f"{source.name} does not match GeoVN revision {REVISION}")

    names = {}
    areas = {}
    for feature in json.loads(data)["features"]:
        properties = feature["properties"]
        code = properties["code"]
        geometry = shape(feature["geometry"])
        if code in areas or not geometry.is_valid or geometry.is_empty:
            raise ValueError(f"Duplicate code or invalid geometry for province {code}")
        names[code] = properties["name"]
        areas[code] = set_precision(geometry, 0.000001)
    if len(areas) != 34:
        raise ValueError(f"Expected 34 provinces, got {len(areas)}")

    # The pinned edition overlaps along one segment shared by codes 82 and 91.
    # Use An Giang's edge there and keep the total land coverage.
    combined = union_all(list(areas.values()))
    areas["82"] = areas["82"].difference(areas["91"])
    if not coverage_is_valid(list(areas.values())) or not combined.equals(
        union_all(list(areas.values()))
    ):
        raise ValueError("The seam repair must preserve land and form a valid coverage")
    source.write_bytes(data)
    return names, areas


def split_frames(areas: dict[str, BaseGeometry]) -> Iterator[
    tuple[Frame, dict[str, list[Polygon]]]
]:
    mainland = {}
    offshore = {"48": [], "56": []}
    window = box(*MAINLAND.bbox)
    for code, geometry in areas.items():
        mainland[code] = []
        for polygon in polygons(geometry):
            if window.covers(polygon):
                mainland[code].append(polygon)
            elif code in offshore:
                offshore[code].append(polygon)
            else:
                raise ValueError(f"Unexpected component outside mainland frame for {code}")
        if not mainland[code]:
            raise ValueError(f"No mainland or nearshore component for {code}")
    yield MAINLAND, mainland

    for key, label, code, count in (
        ("inset-hoang-sa", "Hoàng Sa", "48", 46),
        ("inset-truong-sa", "Trường Sa", "56", 140),
    ):
        parts = offshore[code]
        if len(parts) != count:
            raise ValueError(f"{label}: expected {count} components, got {len(parts)}")
        west, south, east, north = MultiPolygon(parts).bounds
        dx = (east - west) * 0.05
        dy = (north - south) * 0.05
        bbox = (
            round(west - dx, 9), round(south - dy, 9),
            round(east + dx, 9), round(north + dy, 9),
        )
        size = (round((bbox[2] - bbox[0]) * 100), round((bbox[3] - bbox[1]) * 100))
        yield Frame(key, label, bbox, size), {code: parts}


def path_data(frame: Frame, geometry: BaseGeometry) -> str:
    if geometry.is_empty:
        return ""
    if geometry.geom_type == "Polygon":
        rings = (geometry.exterior, *geometry.interiors)
        return "".join(path_data(frame, ring) for ring in rings)
    if geometry.geom_type in ("LinearRing", "LineString"):
        is_ring = geometry.geom_type == "LinearRing"
        coords = list(geometry.coords)
        points = (frame.point(x, y) for x, y in (coords[:-1] if is_ring else coords))
        return "M" + " ".join(f"{x:.2f},{y:.2f}" for x, y in points) + ("Z" if is_ring else "")
    return "".join(path_data(frame, part) for part in geometry.geoms)


def write_frame(
    folder: Path, frame: Frame, provinces: dict[str, list[Polygon]]
) -> dict[str, object]:
    areas = [MultiPolygon(parts) for parts in provinces.values()]
    land = union_all(areas)
    borders = union_all([area.boundary for area in areas]).difference(land.boundary)
    width, height = frame.size
    view_box = [0, 0, width, height]
    svg = f"{frame.key}.svg"
    raster = f"{frame.key}.webp"
    (folder / svg).write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" '
        f'width="{width}" height="{height}">\n'
        f'  <title>{escape(frame.label)}</title>\n'
        f'  <path id="land" fill="#fff" fill-rule="evenodd" clip-rule="evenodd" '
        f'd="{path_data(frame, land)}"/>\n'
        f'  <path id="province-lines" fill="none" stroke="#6B5B45" stroke-width="2" '
        f'stroke-linecap="round" stroke-linejoin="round" d="{path_data(frame, borders)}"/>\n'
        '</svg>\n',
        encoding="utf-8", newline="\n",
    )
    url = frame.request_url()
    # A cached JPEG must come from this exact bbox, projection and pixel size.
    request_id = sha256(url.encode("ascii")).hexdigest()[:16]
    source = CACHE / f"{frame.key}-{request_id}.jpg"
    data = read_source(source, url)
    with Image.open(BytesIO(data), formats=["JPEG"]) as image:
        image.load()
        if image.size != frame.size or image.mode != "RGB" or max(ImageStat.Stat(image).stddev) < 3:
            raise ValueError(f"{frame.label}: unexpected dimensions, mode or blank WMS raster")
        image.save(folder / raster, format="WEBP", quality=88, method=6)
    source.write_bytes(data)
    return {
        "id": frame.key, "label": frame.label, "bbox": frame.bbox, "viewBox": view_box,
        "width": width, "height": height, "svg": svg, "image": raster, "wmsUrl": url,
        "provinceCodes": list(provinces),
        "componentCount": sum(len(parts) for parts in provinces.values()),
    }


def write_logo(data: bytes, target: Path, width: int, *, crop: bool = False) -> None:
    with Image.open(BytesIO(data), formats=["PNG"]) as source:
        rgba = source.convert("RGBA")
        bounds = rgba.getbbox()
        if bounds is None:
            raise ValueError(f"{target.name}: artwork is entirely transparent")
        if crop:
            rgba = rgba.crop(bounds)
        size = (width, round(width * rgba.height / rgba.width))
        rgba.resize(size, Image.Resampling.LANCZOS).save(target, optimize=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--koi", type=Path, default=DEFAULT_KOI,
                        help="Path to the original transparent A9K56 PNG")
    args = parser.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    names, areas = load_provinces()
    koi = args.koi.read_bytes()
    crest_source = CACHE / "crest.png"
    crest = read_source(crest_source, CREST_URL)
    with tempfile.TemporaryDirectory(dir=CACHE) as staged:
        folder = Path(staged)
        write_logo(koi, folder / "a9k56-logo.png", 360, crop=True)
        write_logo(crest, folder / "ptcnn-crest.png", 216)
        crest_source.write_bytes(crest)
        frames = [write_frame(folder, frame, parts) for frame, parts in split_frames(areas)]
        manifest = {
            "projection": "EPSG:4326",
            "boundarySource": {"revision": REVISION, "url": BOUNDARIES_URL,
                               "sha256": BOUNDARIES_SHA256},
            "imageryCredit": "NASA Blue Marble Next Generation satellite mosaic via NASA GIBS",
            "provinces": [{"code": code, "name": name} for code, name in names.items()],
            "frames": frames,
        }
        (folder / "manifest.json").write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8", newline="\n",
        )
        # Publish only after all source inputs and frames have passed validation.
        for staged_file in folder.iterdir():
            group = "brand" if staged_file.suffix == ".png" else "map"
            output_directory = ASSETS / group
            output_directory.mkdir(parents=True, exist_ok=True)
            staged_file.replace(output_directory / staged_file.name)


if __name__ == "__main__":
    main()

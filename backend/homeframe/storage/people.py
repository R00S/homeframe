"""People records and their image files.

Two stores in one, because they have to stay in step: the JSON record says a
person has a photo, and the bytes live on disk beside it. Splitting them across
two call sites is how you end up with a record pointing at a file that is not
there — which renders as a broken image on a wall, forever, because nothing
ever re-checks.

So every write goes through here and the file is the *first* thing written and
the *last* thing deleted. A crash between the two leaves an orphan file, which
is invisible and costs 80KB; the other ordering leaves a record promising a
picture that does not exist, which is visible and permanent.
"""

from __future__ import annotations

import io
import re
import threading
from pathlib import Path

from homeframe.core.logging import get_logger
from homeframe.models.person import (
    ALLOWED_IMAGE_TYPES,
    PERSON_COLLECTION,
    PERSON_SCHEMA_VERSION,
    Person,
    PersonPhoto,
    PhotoCrop,
    utcnow_iso,
)
from homeframe.storage.json_store import Edit, JsonStore, RecordNotFound, StorageError

log = get_logger(__name__)

#: The widths a person's photograph is kept at for the screens (frontend
#: core/people.js `AVATAR_WIDTHS`): a circle 30-80 px across asks for the
#: smallest that fills it at its pixel ratio, not the 56-67 KB upload.
AVATAR_WIDTHS = (48, 64, 96, 128, 192, 256, 384, 512)
#: What a variant is written as, by the upload's type: a PNG keeps its
#: transparency only when it has some (`_shrink`).
_QUALITY = 82
_sizing = threading.Lock()


def avatar_width(width: int) -> int:
    """The smallest kept width at least `width` (the widest past them all)."""
    return next((w for w in AVATAR_WIDTHS if w >= width), AVATAR_WIDTHS[-1])


def _shrink(data: bytes, width: int) -> tuple[bytes, str] | None:
    """The picture with its *short* side `width` (a circle draws it with
    `object-fit: cover`), turned upright, as JPEG, WebP for a WebP, or PNG when
    it is see-through. None when it is no bigger than that already."""
    from PIL import Image, ImageOps

    with Image.open(io.BytesIO(data)) as source:
        image = ImageOps.exif_transpose(source)
        short = min(image.size)
        if short <= width:
            return None
        scale = width / short
        size = (max(1, round(image.width * scale)), max(1, round(image.height * scale)))
        clear = image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info)
        image = image.convert("RGBA" if clear else "RGB").resize(size, Image.LANCZOS)
        out = io.BytesIO()
        if source.format == "WEBP":
            image.save(out, "WEBP", quality=_QUALITY)
            return out.getvalue(), "image/webp"
        if clear:
            image.save(out, "PNG", optimize=True)
            return out.getvalue(), "image/png"
        image.save(out, "JPEG", quality=_QUALITY, optimize=True, progressive=True)
        return out.getvalue(), "image/jpeg"


class PeopleStore:
    def __init__(self, store: JsonStore, media_dir: Path) -> None:
        self._records = store.collection(
            PERSON_COLLECTION, current_version=PERSON_SCHEMA_VERSION
        )
        self._media = media_dir
        self._media.mkdir(parents=True, exist_ok=True)

    # --- records -----------------------------------------------------------

    def everyone(self) -> list[Person]:
        """Every record, pets included: for the backup and for choosing a new id."""
        return [Person.model_validate(record) for record in self._records.list_all()]

    def list(self) -> list[Person]:
        """The people. A pet (#157) is a record here and not a person: it has
        no presence, no sign-in and no chores, so nothing that lists the
        household meets one."""
        return [person for person in self.everyone() if person.pet is None]

    def names(self) -> dict[str, str]:
        """The names given here, by Home Assistant entity id; someone never renamed is
        not in it (Home Assistant's name is theirs)."""
        return {p.entity_id: p.display_name for p in self.list() if p.entity_id and p.display_name}

    def pets(self) -> list[Person]:
        return sorted((person for person in self.everyone() if person.pet is not None),
                      key=lambda pet: (pet.display_name or pet.id).lower())

    def get(self, person_id: str) -> Person | None:
        try:
            return Person.model_validate(self._records.get(person_id))
        except (RecordNotFound, StorageError):
            return None

    def save(self, person: Person, *, edit: Edit | None = None) -> Person:
        record = self._records.put(person.id, person.model_dump(mode="json"), edit=edit)
        person.revision = record["revision"]
        return person

    def delete(self, person_id: str) -> None:
        """Forget a person entirely — record and picture."""
        person = self.get(person_id)
        if person is not None and person.photo is not None:
            self._remove_file(person_id, person.photo.content_type)
        self._drop_sized(person_id)
        try:
            self._records.delete(person_id)
        except (RecordNotFound, StorageError):
            pass

    # --- the picture -------------------------------------------------------

    def photo_path(self, person_id: str, content_type: str) -> Path:
        suffix = ALLOWED_IMAGE_TYPES[content_type]
        return self._media / f"{person_id}{suffix}"

    def read_photo(self, person: Person) -> bytes | None:
        if person.photo is None:
            return None
        path = self.photo_path(person.id, person.photo.content_type)
        try:
            return path.read_bytes()
        except OSError:
            # The record says there is a picture and there is not. Say so once,
            # loudly, rather than serving an empty body that renders as a
            # broken image with no explanation anywhere.
            log.warning(
                "person_photo_missing", person_id=person.id, path=str(path)
            )
            return None

    def read_photo_at(self, person: Person, width: int) -> tuple[bytes, str] | None:
        """The photograph at a kept width (`avatar_width`), made once and kept
        beside the upload (`sized/`, per revision); the upload itself when it
        is that small already or cannot be read as a picture."""
        if person.photo is None:
            return None
        width = avatar_width(width)
        stem = f"{person.id}-{person.photo.revision}-{width}"
        sized = self._media / "sized"
        kinds = ((".jpg", "image/jpeg"), (".webp", "image/webp"), (".png", "image/png"))
        for suffix, kind in kinds:
            try:
                return (sized / f"{stem}{suffix}").read_bytes(), kind
            except OSError:
                continue
        data = self.read_photo(person)
        if data is None:
            return None
        try:
            made = _shrink(data, width)
        except Exception:  # noqa: BLE001 - an unreadable upload is served as it is
            log.warning("person_photo_unsized", person_id=person.id, width=width)
            made = None
        if made is None:
            return data, person.photo.content_type
        body, kind = made
        suffix = ALLOWED_IMAGE_TYPES[kind]
        with _sizing:
            sized.mkdir(parents=True, exist_ok=True)
            path = sized / f"{stem}{suffix}"
            temp = path.with_suffix(path.suffix + ".part")
            temp.write_bytes(body)
            temp.replace(path)
        return body, kind

    def _drop_sized(self, person_id: str) -> None:
        """The kept widths of a picture that changed or went."""
        sized = self._media / "sized"
        # Only this person's: another id may begin with this one ("alex", "alex-2").
        mine = re.compile(rf"^{re.escape(person_id)}-\d+-\d+\.(?:jpg|png|webp)$")
        try:
            for path in sized.glob(f"{person_id}-*"):
                if mine.match(path.name):
                    path.unlink(missing_ok=True)
        except OSError:
            pass

    def set_photo(self, person: Person, data: bytes, content_type: str) -> Person:
        """Replace a person's picture. Bytes first, record second."""
        # A format change leaves the previous file behind under its own
        # extension, so it goes before the new one is written.
        if person.photo is not None and person.photo.content_type != content_type:
            self._remove_file(person.id, person.photo.content_type)

        path = self.photo_path(person.id, content_type)
        # Written whole and moved into place: a panel fetching mid-write would
        # otherwise get a truncated JPEG and cache it.
        temp = path.with_suffix(path.suffix + ".part")
        temp.write_bytes(data)
        temp.replace(path)
        self._drop_sized(person.id)

        person.photo = PersonPhoto(
            content_type=content_type,
            size_bytes=len(data),
            uploaded_at=utcnow_iso(),
            revision=(person.photo.revision + 1) if person.photo else 1,
        )
        return self.save(person)

    def clear_photo(self, person: Person) -> Person:
        """Remove the picture but keep the person and their framing."""
        if person.photo is not None:
            self._remove_file(person.id, person.photo.content_type)
        self._drop_sized(person.id)
        person.photo = None
        return self.save(person)

    def set_crop(self, person: Person, crop: PhotoCrop) -> Person:
        person.crop = crop
        return self.save(person)

    def _remove_file(self, person_id: str, content_type: str) -> None:
        try:
            self.photo_path(person_id, content_type).unlink(missing_ok=True)
        except OSError as error:
            log.warning("person_photo_unlink_failed", person_id=person_id, error=str(error))

# PRD: Files and file links — NestJS + PostgreSQL rewrite

Status: draft. See the [data model diagram and legend](images/files-and-links-data-model.png).

## Goal

Provide a shared file library for product images and documents, order attachments,
and other files. A product or order can have several files, and the same uploaded
file can be reused by several records. The library shows files and their links.

## Structure

```mermaid
erDiagram
    files ||--o{ file_links : has

    files {
        bigint id PK
        text file_name
        text mime_type
        bigint size_bytes
        text uri
        timestamptz created_at
        timestamptz updated_at
    }

    file_links {
        bigint id PK
        bigint file_id FK
        text entity_type
        bigint entity_id
    }
```

`files` stores file details. `uri` identifies the file's storage location;
it is separate from `id`, so the file can retain its identity if its location
changes. The file content is stored outside the database. `mime_type` describes
the format, for example `image/jpeg` or `application/pdf`.

`file_links` associates a file with a record. `file_id` references `files.id`;
`entity_type` identifies the kind of record, such as a product or order, and
`entity_id` identifies that record. One file can have multiple links.

The application checks that a linked record exists. A generic `entity_type` and
`entity_id` cannot use an ordinary foreign key to reference different tables.
How links are maintained when a record is removed remains to be decided.

File access uses dedicated permissions that can be assigned to roles. The exact
permissions and how they interact with access to linked records remain open.
Google Drive is being considered as an initial storage provider; the choice is
not yet final.

## Unlinking and deletion

- The first version allows an authorized user to remove a file's link to a record.
- Unlinking leaves the file in the library and storage, including when no links remain. Other links are unchanged.
- The first version does not provide file deletion. Consider a separate interface later for deleting individual files or batches; its rules and permissions remain to be decided.

## Open questions

- How are a product's primary image and image order stored for each link?
- Who may upload, view, link, unlink and delete files? How do permissions work when a file is shared?
- Which file formats and size limits do we support, and how do we validate uploads?
- Which URI schemes and storage locations will the first version support?

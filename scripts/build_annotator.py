"""Build the classic offline script, or add it to a new UTF-8 review copy."""
import argparse
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path


RUNTIME = Path(__file__).resolve().parents[1] / 'runtime'
PARTS = ('archive', 'store', 'anchors', 'capture', 'marks', 'surface', 'controller')


def bundle(*, shared=False, lab=False):
    """Use shared=True only where the host already embeds structure + notes-store."""
    chunks = [";(function (host) {\n'use strict';"]
    if shared:
        chunks.append('const {ArtifactStructure: S, NotesStore} = host;')
    else:
        chunks.append('const local = {};\n(function (window, module) {')
        for name in ('structure.js', 'notes-store.js'):
            chunks.append((RUNTIME / name).read_text(encoding='utf-8'))
        chunks.append('})(local);\nconst {ArtifactStructure: S, NotesStore} = local;')
    for name in PARTS:
        chunks.append((RUNTIME / 'annotator' / (name + '.js')).read_text(encoding='utf-8'))
    if lab:
        chunks.append('host.createLabAnnotator = createLabAnnotator;')
    chunks.append('})(window);')
    return re.sub('</script', r'<\\/script', '\n'.join(chunks), flags=re.I)


class BodyEnd(HTMLParser):
    position = None

    def handle_endtag(self, tag):
        if tag == 'body':
            self.position = self.getpos()


def review_copy(source, document_id):
    with source.open('rb') as stream:
        raw = stream.read(32 * 1024 * 1024 + 1)
    if len(raw) > 32 * 1024 * 1024:
        raise ValueError('HTML exceeds 32 MiB; use the script directly')
    html = raw.decode('utf-8')
    parser = BodyEnd()
    parser.feed(html)
    parser.close()
    index = len(html)
    if parser.position:
        line, column = parser.position
        index = sum(len(row) + 1 for row in html.split('\n')[:line - 1]) + column
    if not document_id.strip() or len(document_id.encode('utf-16-le')) > 600:
        raise ValueError('Use a stable nonblank document ID (max 300 UTF-16 units)')
    name = json.dumps(document_id).replace('<', '\\u003c')
    init = 'window.Annotator.mount({documentId:' + name + '});'
    return html[:index] + '<script>\n' + bundle() + '\n' + init + '\n</script>' + html[index:]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', help='New file, or - for stdout')
    parser.add_argument('--html', type=Path)
    parser.add_argument('--document')
    parser.add_argument('--lab', action='store_true', help='Also expose createLabAnnotator')
    args = parser.parse_args()
    if bool(args.html) != bool(args.document) or (args.html and args.lab):
        parser.error('Pair --html and --document, without --lab')
    result = review_copy(args.html, args.document) if args.html else bundle(lab=args.lab)
    if args.output == '-':
        sys.stdout.buffer.write(result.encode('utf-8'))
    else:
        with Path(args.output).open('xb') as output:
            output.write(result.encode('utf-8'))


if __name__ == '__main__':
    main()

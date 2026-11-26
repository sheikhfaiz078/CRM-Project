<?php
declare(strict_types=1);

/**
 * Dependency-free CSV + XLSX reading and writing (uses ZipArchive, which is
 * enabled on Hostinger). Exports stream directly to the browser.
 */
final class Spreadsheet
{
    /** Reads the first sheet of an .xlsx or a .csv into an array of rows. */
    public static function read(string $path, string $originalName): array
    {
        $ext = strtolower(pathinfo($originalName, PATHINFO_EXTENSION));
        if ($ext === 'xlsx') {
            return self::readXlsx($path);
        }
        if (in_array($ext, ['csv', 'txt'], true)) {
            return self::readCsv($path);
        }
        throw new DomainException('Upload a .csv or .xlsx file (older .xls files must be saved as .xlsx or CSV first).');
    }

    private static function readCsv(string $path): array
    {
        $fh = fopen($path, 'rb');
        if (!$fh) {
            throw new RuntimeException('Cannot open the uploaded file.');
        }
        $first = (string)fgets($fh);
        $delim = substr_count($first, ';') > substr_count($first, ',') ? ';' : (substr_count($first, "\t") > substr_count($first, ',') ? "\t" : ',');
        rewind($fh);
        $rows = [];
        while (($r = fgetcsv($fh, 0, $delim, '"', '\\')) !== false) {
            if ($r === [null]) {
                continue;
            }
            $rows[] = array_map(static fn($c) => is_string($c) ? trim(self::toUtf8($c)) : '', $r);
        }
        fclose($fh);
        if ($rows && isset($rows[0][0])) {
            $rows[0][0] = preg_replace('/^\xEF\xBB\xBF/', '', $rows[0][0]);
        }
        return $rows;
    }

    private static function toUtf8(string $s): string
    {
        return mb_check_encoding($s, 'UTF-8') ? $s : (string)mb_convert_encoding($s, 'UTF-8', 'Windows-1252');
    }

    private static function readXlsx(string $path): array
    {
        if (!class_exists('ZipArchive')) {
            throw new RuntimeException('The PHP zip extension is required for .xlsx files. Upload a CSV instead.');
        }
        $zip = new ZipArchive();
        if ($zip->open($path) !== true) {
            throw new DomainException('This does not look like a valid .xlsx file.');
        }
        $shared = [];
        $ss = $zip->getFromName('xl/sharedStrings.xml');
        if ($ss !== false) {
            $x = simplexml_load_string($ss, 'SimpleXMLElement', LIBXML_NONET);
            foreach ($x->si as $si) {
                if (isset($si->t)) {
                    $shared[] = (string)$si->t;
                } else {
                    $t = '';
                    foreach ($si->r as $r) {
                        $t .= (string)$r->t;
                    }
                    $shared[] = $t;
                }
            }
        }
        $sheetPath = 'xl/worksheets/sheet1.xml';
        $wbRels = $zip->getFromName('xl/_rels/workbook.xml.rels');
        $wb = $zip->getFromName('xl/workbook.xml');
        if ($wbRels !== false && $wb !== false) {
            $wbx = simplexml_load_string($wb, 'SimpleXMLElement', LIBXML_NONET);
            $relx = simplexml_load_string($wbRels, 'SimpleXMLElement', LIBXML_NONET);
            $sheet = $wbx->sheets->sheet[0] ?? null;
            if ($sheet) {
                $rid = (string)$sheet->attributes('http://schemas.openxmlformats.org/officeDocument/2006/relationships')['id'];
                foreach ($relx->Relationship as $rel) {
                    if ((string)$rel['Id'] === $rid) {
                        $target = ltrim((string)$rel['Target'], '/');
                        $sheetPath = str_starts_with($target, 'xl/') ? $target : 'xl/' . $target;
                    }
                }
            }
        }
        $xml = $zip->getFromName($sheetPath);
        $zip->close();
        if ($xml === false) {
            throw new DomainException('Could not find a worksheet in this file.');
        }
        $sx = simplexml_load_string($xml, 'SimpleXMLElement', LIBXML_NONET);
        $rows = [];
        foreach ($sx->sheetData->row as $row) {
            $cells = [];
            $seq = 0;
            foreach ($row->c as $c) {
                $ref = (string)$c['r'];
                $col = $ref !== '' ? self::colIndex(preg_replace('/\d+/', '', $ref)) : $seq;
                $seq = $col + 1;
                $t = (string)$c['t'];
                if ($t === 's') {
                    $v = $shared[(int)$c->v] ?? '';
                } elseif ($t === 'inlineStr') {
                    $v = (string)$c->is->t;
                } else {
                    $v = (string)$c->v;
                }
                $cells[$col] = trim($v);
            }
            if (!$cells) {
                continue;
            }
            $max = max(array_keys($cells));
            $line = [];
            for ($i = 0; $i <= $max; $i++) {
                $line[] = $cells[$i] ?? '';
            }
            $rows[] = $line;
        }
        return $rows;
    }

    private static function colIndex(string $letters): int
    {
        $n = 0;
        foreach (str_split(strtoupper($letters)) as $ch) {
            $n = $n * 26 + (ord($ch) - 64);
        }
        return $n - 1;
    }

    /** Converts Excel serial dates or common text dates to Y-m-d (or null). */
    public static function toDate(?string $v): ?string
    {
        $v = trim((string)$v);
        if ($v === '') {
            return null;
        }
        if (is_numeric($v) && (float)$v > 20000 && (float)$v < 80000) {
            return gmdate('Y-m-d', (int)round(((float)$v - 25569) * 86400));
        }
        foreach (['Y-m-d', 'd-m-Y', 'd/m/Y', 'd.m.Y', 'Y/m/d', 'd-M-Y', 'd M Y', 'Y-m-d H:i:s', 'd/m/Y H:i'] as $f) {
            $d = DateTime::createFromFormat($f, $v);
            if ($d) {
                return $d->format('Y-m-d');
            }
        }
        $t = strtotime($v);
        return $t ? date('Y-m-d', $t) : null;
    }

    /** Maps header row to field keys using an alias map: [field => [aliases...]]. */
    public static function mapHeaders(array $header, array $aliases): array
    {
        $map = [];
        foreach ($header as $i => $h) {
            $norm = strtolower(preg_replace('/[^a-z0-9]+/i', '', (string)$h));
            foreach ($aliases as $field => $names) {
                foreach ((array)$names as $n) {
                    if ($norm === strtolower(preg_replace('/[^a-z0-9]+/i', '', $n))) {
                        $map[$field] = $i;
                        continue 3;
                    }
                }
            }
        }
        return $map;
    }

    /** Streams a download in CSV (Excel-friendly UTF-8 BOM) or XLSX. */
    public static function download(string $filename, array $headers, iterable $rows, string $format = 'csv'): never
    {
        $filename = preg_replace('/[^A-Za-z0-9_\-]+/', '-', $filename) . '-' . date('Ymd-His');
        if ($format === 'xlsx' && class_exists('ZipArchive')) {
            self::xlsx($filename, $headers, $rows);
        }
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="' . $filename . '.csv"');
        header('Cache-Control: no-store');
        $out = fopen('php://output', 'wb');
        fwrite($out, "\xEF\xBB\xBF");
        fputcsv($out, $headers, ',', '"', '\\');
        foreach ($rows as $r) {
            fputcsv($out, array_map([self::class, 'safeCell'], array_values($r)), ',', '"', '\\');
        }
        fclose($out);
        exit;
    }

    /** Neutralises spreadsheet formula injection. */
    public static function safeCell(mixed $v): string
    {
        $s = (string)($v ?? '');
        if ($s !== '' && in_array($s[0], ['=', '+', '-', '@', "\t", "\r"], true) && !is_numeric($s)) {
            return "'" . $s;
        }
        return $s;
    }

    private static function xlsx(string $filename, array $headers, iterable $rows): never
    {
        $tmp = tempnam(sys_get_temp_dir(), 'xlsx');
        $zip = new ZipArchive();
        $zip->open($tmp, ZipArchive::OVERWRITE);
        $zip->addFromString('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
        $zip->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
        $zip->addFromString('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Export" sheetId="1" r:id="rId1"/></sheets></workbook>');
        $zip->addFromString('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
        $zip->addFromString('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0"/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>');
        $x = static fn(string $s): string => htmlspecialchars(preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F]/', '', $s), ENT_XML1 | ENT_QUOTES, 'UTF-8');
        $sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>';
        $colName = static function (int $i): string {
            $s = '';
            for ($i++; $i > 0; $i = intdiv($i - 1, 26)) {
                $s = chr(65 + ($i - 1) % 26) . $s;
            }
            return $s;
        };
        $sheet .= '<row r="1">';
        foreach (array_values($headers) as $ci => $h) {
            $sheet .= '<c r="' . $colName($ci) . '1" t="inlineStr" s="1"><is><t>' . $x((string)$h) . '</t></is></c>';
        }
        $sheet .= '</row>';
        $n = 1;
        foreach ($rows as $r) {
            $n++;
            $sheet .= '<row r="' . $n . '">';
            foreach (array_values($r) as $ci => $v) {
                $ref = $colName($ci) . $n;
                if (is_int($v) || is_float($v) || (is_string($v) && $v !== '' && is_numeric($v) && !preg_match('/^0\d|^\+|e/i', $v) && strlen($v) < 15)) {
                    $sheet .= '<c r="' . $ref . '"><v>' . $v . '</v></c>';
                } else {
                    $sheet .= '<c r="' . $ref . '" t="inlineStr"><is><t xml:space="preserve">' . $x((string)($v ?? '')) . '</t></is></c>';
                }
            }
            $sheet .= '</row>';
        }
        $sheet .= '</sheetData></worksheet>';
        $zip->addFromString('xl/worksheets/sheet1.xml', $sheet);
        $zip->close();
        header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        header('Content-Disposition: attachment; filename="' . $filename . '.xlsx"');
        header('Content-Length: ' . filesize($tmp));
        header('Cache-Control: no-store');
        readfile($tmp);
        @unlink($tmp);
        exit;
    }
}

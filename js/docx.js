/* docx.js — 零依赖生成标准 .docx（手写 ZIP + OOXML）
   之前导出的是 HTML 伪装 .doc，Word 打开会弹「格式与扩展名不符」。
   docx 本质是一个 zip：这里用 store（不压缩）方式手写，Word / WPS / LibreOffice 都能直接打开。

   产物包含：正文、命名样式表（styles.xml，改样式即可全局调版式）、
   页脚页码、文档属性；全书导出可带可更新目录域（打开时 Word 会问是否更新域）。 */
window.App = window.App || {};
(function (A) {
  'use strict';

  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var i = 0; i < 256; i++) {
      var c = i;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function utf8(str) { return new TextEncoder().encode(str); }

  // 固定时间戳：产物可复现，也避免不同机器打出不同二进制
  var DOS_TIME = (12 << 11) | (0 << 5) | 0;
  var DOS_DATE = ((2024 - 1980) << 9) | (1 << 5) | 1;

  /* files: [{ name: 'word/document.xml', data: Uint8Array }] → Blob */
  function zipStore(files) {
    var parts = [], central = [], offset = 0;

    files.forEach(function (f) {
      var nameBytes = utf8(f.name);
      var crc = crc32(f.data);

      var local = new Uint8Array(30 + nameBytes.length);
      var dv = new DataView(local.buffer);
      dv.setUint32(0, 0x04034b50, true);      // local file header
      dv.setUint16(4, 20, true);              // version needed
      dv.setUint16(6, 0, true);               // flags
      dv.setUint16(8, 0, true);               // method 0 = store
      dv.setUint16(10, DOS_TIME, true);
      dv.setUint16(12, DOS_DATE, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, f.data.length, true);  // compressed size
      dv.setUint32(22, f.data.length, true);  // uncompressed size
      dv.setUint16(26, nameBytes.length, true);
      dv.setUint16(28, 0, true);              // extra len
      local.set(nameBytes, 30);
      parts.push(local, f.data);

      var cd = new Uint8Array(46 + nameBytes.length);
      var cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);      // central directory header
      cv.setUint16(4, 20, true);              // version made by
      cv.setUint16(6, 20, true);              // version needed
      cv.setUint16(8, 0, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, DOS_TIME, true);
      cv.setUint16(14, DOS_DATE, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, f.data.length, true);
      cv.setUint32(24, f.data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);              // extra len
      cv.setUint16(32, 0, true);              // comment len
      cv.setUint16(34, 0, true);              // disk number start
      cv.setUint16(36, 0, true);              // internal attrs
      cv.setUint32(38, 0, true);              // external attrs
      cv.setUint32(42, offset, true);         // relative offset
      cd.set(nameBytes, 46);
      central.push(cd);

      offset += local.length + f.data.length;
    });

    var cdSize = central.reduce(function (n, c) { return n + c.length; }, 0);
    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);        // end of central directory
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob(parts.concat(central, [eocd]), {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
  }

  // XML 文本转义：控制字符必须先剔除，否则 Word 会直接报文件损坏
  function xmlEsc(s) {
    return String(s == null ? '' : s)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }

  var W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  var R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  var REL = 'http://schemas.openxmlformats.org/package/2006/relationships';

  /* 段落只挂样式名，具体版式全在 styles.xml 里：用户在 Word 里改一次样式就能全局调版 */
  function para(text, styleId) {
    var pPr = styleId ? '<w:pPr><w:pStyle w:val="' + styleId + '"/></w:pPr>' : '';
    return '<w:p>' + pPr + '<w:r><w:t xml:space="preserve">' + xmlEsc(text) + '</w:t></w:r></w:p>';
  }

  function stylesXml(opt) {
    var bodyFont = xmlEsc(opt.fontBody || 'SimSun');
    var headFont = xmlEsc(opt.fontHeading || 'SimHei');
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:styles xmlns:w="' + W + '">' +
      '<w:docDefaults><w:rPrDefault><w:rPr>' +
      '<w:rFonts w:ascii="Times New Roman" w:eastAsia="' + bodyFont + '" w:hAnsi="Times New Roman"/>' +
      '<w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/>' +
      '</w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      // 正文：首行缩进两字符、两端对齐
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/>' +
      '<w:pPr><w:ind w:firstLineChars="200" w:firstLine="480"/><w:jc w:val="both"/></w:pPr></w:style>' +
      // 书名：居中大号，不进目录（没有 outlineLvl）
      '<w:style w:type="paragraph" w:styleId="DocTitle"><w:name w:val="Doc Title"/><w:basedOn w:val="Normal"/><w:qFormat/>' +
      '<w:pPr><w:ind w:firstLine="0" w:firstLineChars="0"/><w:jc w:val="center"/><w:spacing w:before="240" w:after="360"/></w:pPr>' +
      '<w:rPr><w:rFonts w:ascii="' + headFont + '" w:eastAsia="' + headFont + '" w:hAnsi="' + headFont + '"/><w:b/><w:sz w:val="44"/><w:szCs w:val="44"/></w:rPr></w:style>' +
      // 一级标题（卷）：目录级别 1
      '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:qFormat/>' +
      '<w:pPr><w:ind w:firstLine="0" w:firstLineChars="0"/><w:spacing w:before="360" w:after="240"/><w:outlineLvl w:val="0"/></w:pPr>' +
      '<w:rPr><w:rFonts w:ascii="' + headFont + '" w:eastAsia="' + headFont + '" w:hAnsi="' + headFont + '"/><w:b/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr></w:style>' +
      // 二级标题（章）：目录级别 2
      '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:qFormat/>' +
      '<w:pPr><w:ind w:firstLine="0" w:firstLineChars="0"/><w:spacing w:before="320" w:after="200"/><w:outlineLvl w:val="1"/></w:pPr>' +
      '<w:rPr><w:rFonts w:ascii="' + headFont + '" w:eastAsia="' + headFont + '" w:hAnsi="' + headFont + '"/><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>' +
      // 目录标题：样式像标题但不进目录
      '<w:style w:type="paragraph" w:styleId="TOCHeading"><w:name w:val="TOC Heading"/><w:basedOn w:val="Normal"/><w:qFormat/>' +
      '<w:pPr><w:ind w:firstLine="0" w:firstLineChars="0"/><w:jc w:val="center"/><w:spacing w:before="240" w:after="240"/></w:pPr>' +
      '<w:rPr><w:rFonts w:ascii="' + headFont + '" w:eastAsia="' + headFont + '" w:hAnsi="' + headFont + '"/><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>' +
      // 页脚：居中、小号
      '<w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/>' +
      '<w:pPr><w:ind w:firstLine="0" w:firstLineChars="0"/><w:jc w:val="center"/></w:pPr>' +
      '<w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style>' +
      '</w:styles>';
  }

  var FOOTER_XML =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:ftr xmlns:w="' + W + '"><w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr>' +
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
    '<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>' +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
    '<w:r><w:t>1</w:t></w:r>' +
    '<w:r><w:fldChar w:fldCharType="end"/></w:r>' +
    '</w:p></w:ftr>';

  // 目录域：Word 打开时会提示更新域；也可以手动按 F9 / 右键「更新域」
  function tocXml() {
    return para('目录', 'TOCHeading') +
      '<w:p><w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>' +
      '<w:r><w:instrText xml:space="preserve"> TOC \\o "1-2" \\h \\z \\u </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
      '<w:r><w:t>（在 Word 里右键「更新域」或按 F9 生成目录）</w:t></w:r>' +
      '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>' +
      '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
  }

  function contentTypes(withToc, pageNumbers) {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      (pageNumbers ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : '') +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      (withToc ? '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' : '') +
      '</Types>';
  }

  var ROOT_RELS =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="' + REL + '">' +
    '<Relationship Id="rId1" Type="' + R + '/officeDocument" Target="word/document.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
    '</Relationships>';

  function docRels(withToc, pageNumbers) {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="' + REL + '">' +
      '<Relationship Id="rId1" Type="' + R + '/styles" Target="styles.xml"/>' +
      (pageNumbers ? '<Relationship Id="rId2" Type="' + R + '/footer" Target="footer1.xml"/>' : '') +
      (withToc ? '<Relationship Id="rId3" Type="' + R + '/settings" Target="settings.xml"/>' : '') +
      '</Relationships>';
  }

  // updateFields=true：Word 打开时主动问要不要更新域，目录才会真正生成
  var SETTINGS_XML =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:settings xmlns:w="' + W + '"><w:updateFields w:val="true"/></w:settings>';

  function coreXml(title) {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
      'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:title>' + xmlEsc(title || '') + '</dc:title>' +
      '<dc:creator>笔墨 Bimo</dc:creator>' +
      '<cp:lastModifiedBy>笔墨 Bimo</cp:lastModifiedBy>' +
      '</cp:coreProperties>';
  }

  /* blocks: [{ heading?: string, level?: 1|2, text?: string }]
     opt: { toc?: bool, pageNumbers?: bool(默认 true), fontBody?, fontHeading? } */
  A.docxBlob = function (title, blocks, opt) {
    opt = opt || {};
    var pageNumbers = opt.pageNumbers !== false;
    var body = '';
    if (title) body += para(title, 'DocTitle');
    var hasHeading = (blocks || []).some(function (b) { return !!b.heading; });
    var withToc = !!opt.toc && hasHeading;   // 没有标题就没什么可列的，不插空目录
    if (withToc) body += tocXml();

    (blocks || []).forEach(function (b) {
      if (b.heading) body += para(b.heading, b.level === 1 ? 'Heading1' : 'Heading2');
      String(b.text || '').split(/\n+/).forEach(function (p) {
        if (p.trim()) body += para(p.trim(), 'Normal');
      });
    });
    if (!body) body = para('（空文档）', 'Normal');

    var sectPr = '<w:sectPr>' +
      (pageNumbers ? '<w:footerReference w:type="default" r:id="rId2"/>' : '') +
      '<w:pgSz w:w="11906" w:h="16838"/>' +
      '<w:pgMar w:top="1440" w:right="1800" w:bottom="1440" w:left="1800" w:header="851" w:footer="992" w:gutter="0"/>' +
      '</w:sectPr>';

    var document =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="' + W + '" xmlns:r="' + R + '"><w:body>' +
      body + sectPr + '</w:body></w:document>';

    var files = [
      { name: '[Content_Types].xml', data: utf8(contentTypes(withToc, pageNumbers)) },
      { name: '_rels/.rels', data: utf8(ROOT_RELS) },
      { name: 'docProps/core.xml', data: utf8(coreXml(title)) },
      { name: 'word/_rels/document.xml.rels', data: utf8(docRels(withToc, pageNumbers)) },
      { name: 'word/styles.xml', data: utf8(stylesXml(opt)) },
      { name: 'word/document.xml', data: utf8(document) }
    ];
    if (pageNumbers) files.push({ name: 'word/footer1.xml', data: utf8(FOOTER_XML) });
    if (withToc) files.push({ name: 'word/settings.xml', data: utf8(SETTINGS_XML) });

    return zipStore(files);
  };

  A.docxFromText = function (title, text, opt) {
    return A.docxBlob(title, [{ text: text }], opt);
  };

  A.docxZip = zipStore;   // 供自测直接断言 ZIP 结构
})(window.App);

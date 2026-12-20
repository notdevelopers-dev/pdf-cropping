// SPDX-License-Identifier: GPL-3.0-or-later
// Автоматично знято з argparse pdfCropMargins 2.2.1 (manpage_data.cmd_parser).
// Не редагувати вручну: dump_argspec.py
export const ARGSPEC = [
 {
  "dest": "help",
  "opts": [
   "-h",
   "--help"
  ],
  "kind": "exit0"
 },
 {
  "dest": "pdf_input_doc",
  "opts": [],
  "nargs": "+",
  "type": null,
  "default": null,
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "outfile",
  "opts": [
   "-o",
   "--outfile"
  ],
  "nargs": 1,
  "type": null,
  "default": [],
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "verbose",
  "opts": [
   "-v",
   "--verbose"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "gui",
  "opts": [
   "-gui",
   "--gui"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "percentRetain",
  "opts": [
   "-p",
   "--percentRetain"
  ],
  "nargs": 1,
  "type": "float",
  "default": [
   10.0
  ],
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "percentRetain4",
  "opts": [
   "-p4",
   "-pppp",
   "--percentRetain4"
  ],
  "nargs": 4,
  "type": "float",
  "default": null,
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "percentText",
  "opts": [
   "-pt",
   "--percentText"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "absoluteOffset",
  "opts": [
   "-a",
   "--absoluteOffset"
  ],
  "nargs": 1,
  "type": "float",
  "default": [
   0.0
  ],
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "absoluteOffset4",
  "opts": [
   "-a4",
   "-aaaa",
   "--absoluteOffset4"
  ],
  "nargs": 4,
  "type": "float",
  "default": null,
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "cropSafe",
  "opts": [
   "-cs",
   "--cropSafe"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "cropSafeMin4",
  "opts": [
   "-csm4",
   "--cropSafeMin4"
  ],
  "nargs": 4,
  "type": "float",
  "default": [
   0.0,
   0.0,
   0.0,
   0.0
  ],
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "absolutePreCrop",
  "opts": [
   "-ap",
   "--absolutePreCrop"
  ],
  "nargs": 1,
  "type": "float",
  "default": [
   0.0
  ],
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "absolutePreCrop4",
  "opts": [
   "-ap4",
   "--absolutePreCrop4"
  ],
  "nargs": 4,
  "type": "float",
  "default": null,
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "uniform",
  "opts": [
   "-u",
   "--uniform"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "uniform4",
  "opts": [
   "-u4",
   "--uniform4"
  ],
  "nargs": 4,
  "type": null,
  "default": null,
  "choices": [
   "t",
   "f"
  ],
  "kind": "_StoreAction"
 },
 {
  "dest": "uniformOrderStat",
  "opts": [
   "-m",
   "--uniformOrderStat"
  ],
  "nargs": 1,
  "type": "int",
  "default": [],
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "uniformOrderStat4",
  "opts": [
   "-m4",
   "-mmmm",
   "--uniformOrderStat4"
  ],
  "nargs": 4,
  "type": "int",
  "default": [],
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "uniformOrderPercent",
  "opts": [
   "-mp",
   "--uniformOrderPercent"
  ],
  "nargs": 1,
  "type": "float",
  "default": [],
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "samePageSize",
  "opts": [
   "-s",
   "--samePageSize"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "samePageSize4",
  "opts": [
   "-s4",
   "--samePageSize4"
  ],
  "nargs": 4,
  "type": null,
  "default": null,
  "choices": [
   "t",
   "f"
  ],
  "kind": "_StoreAction"
 },
 {
  "dest": "samePageSizeOrderStat",
  "opts": [
   "-ms",
   "--samePageSizeOrderStat"
  ],
  "nargs": 1,
  "type": "int",
  "default": [],
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "setSamePageSize",
  "opts": [
   "-ssp",
   "--setSamePageSize"
  ],
  "nargs": 4,
  "type": "float",
  "default": [],
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "evenodd",
  "opts": [
   "-e",
   "--evenodd"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "pages",
  "opts": [
   "-g",
   "-pg",
   "--pages"
  ],
  "nargs": null,
  "type": null,
  "default": null,
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "calcbb",
  "opts": [
   "-c",
   "--calcbb"
  ],
  "nargs": null,
  "type": null,
  "default": "d",
  "choices": [
   "d",
   "m",
   "p",
   "gr",
   "gb",
   "o"
  ],
  "kind": "_StoreAction"
 },
 {
  "dest": "gsBbox",
  "opts": [
   "-gs",
   "--gsBbox"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "gsRender",
  "opts": [
   "-gsr",
   "--gsRender"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "threshold",
  "opts": [
   "-t",
   "--threshold"
  ],
  "nargs": 1,
  "type": "int",
  "default": [
   191
  ],
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "numBlurs",
  "opts": [
   "-nb",
   "--numBlurs"
  ],
  "nargs": null,
  "type": "int",
  "default": 0,
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "numSmooths",
  "opts": [
   "-ns",
   "--numSmooths"
  ],
  "nargs": null,
  "type": "int",
  "default": 0,
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "resX",
  "opts": [
   "-x",
   "--resX"
  ],
  "nargs": null,
  "type": "int",
  "default": 72,
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "resY",
  "opts": [
   "-y",
   "--resY"
  ],
  "nargs": null,
  "type": "int",
  "default": 72,
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "screenRes",
  "opts": [
   "-sr",
   "--screenRes"
  ],
  "nargs": null,
  "type": null,
  "default": null,
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "guiFontSize",
  "opts": [
   "-gf",
   "--guiFontSize"
  ],
  "nargs": null,
  "type": null,
  "default": null,
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "boxesToSet",
  "opts": [
   "-b",
   "--boxesToSet"
  ],
  "nargs": null,
  "type": null,
  "default": [],
  "choices": [
   "m",
   "c",
   "t",
   "a",
   "b"
  ],
  "kind": "_AppendAction"
 },
 {
  "dest": "fullPageBox",
  "opts": [
   "-f",
   "--fullPageBox"
  ],
  "nargs": null,
  "type": null,
  "default": [],
  "choices": [
   "m",
   "c",
   "t",
   "a",
   "b"
  ],
  "kind": "_AppendAction"
 },
 {
  "dest": "restore",
  "opts": [
   "-r",
   "--restore"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "noundosave",
  "opts": [
   "-A",
   "--noundosave"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "gsFix",
  "opts": [
   "-gsf",
   "--gsFix"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "noclobber",
  "opts": [
   "-nc",
   "--noclobber"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "preview",
  "opts": [
   "-pv",
   "--preview"
  ],
  "nargs": null,
  "type": null,
  "default": null,
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "modifyOriginal",
  "opts": [
   "-mo",
   "--modifyOriginal"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "queryModifyOriginal",
  "opts": [
   "-q",
   "--queryModifyOriginal"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "replaceOriginal",
  "opts": [
   "-ro",
   "--replaceOriginal"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "noclobberOriginal",
  "opts": [
   "-nco",
   "--noclobberOriginal"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "usePrefix",
  "opts": [
   "-pf",
   "--usePrefix"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "stringCropped",
  "opts": [
   "-sc",
   "--stringCropped"
  ],
  "nargs": null,
  "type": null,
  "default": "cropped",
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "stringUncropped",
  "opts": [
   "-su",
   "--stringUncropped"
  ],
  "nargs": null,
  "type": null,
  "default": "uncropped",
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "stringSeparator",
  "opts": [
   "-ss",
   "--stringSeparator"
  ],
  "nargs": null,
  "type": null,
  "default": "_",
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "password",
  "opts": [
   "-pw",
   "--password"
  ],
  "nargs": null,
  "type": null,
  "default": null,
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "prevCropped",
  "opts": [
   "-pc",
   "--prevCropped"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "keepHorizCenter",
  "opts": [
   "-khc",
   "--keepHorizCenter"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "keepVertCenter",
  "opts": [
   "-kvc",
   "--keepVertCenter"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "setPageRatios",
  "opts": [
   "-spr",
   "--setPageRatios"
  ],
  "nargs": null,
  "type": "str",
  "default": [],
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "pageRatioWeights",
  "opts": [
   "-prw",
   "--pageRatioWeights"
  ],
  "nargs": 4,
  "type": "float",
  "default": [
   1.0,
   1.0,
   1.0,
   1.0
  ],
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "centerText",
  "opts": [
   "-ct",
   "--centerText"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "centerTextHoriz",
  "opts": [
   "-ch",
   "--centerTextHoriz"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "centerTextVert",
  "opts": [
   "-cv",
   "--centerTextVert"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "centeringStrict",
  "opts": [
   "-cst",
   "--centeringStrict"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "showImages",
  "opts": [
   "-i",
   "--showImages"
  ],
  "nargs": 0,
  "type": null,
  "default": false,
  "choices": null,
  "kind": "_StoreTrueAction"
 },
 {
  "dest": "ghostscriptPath",
  "opts": [
   "-gsp",
   "--ghostscriptPath"
  ],
  "nargs": null,
  "type": "str",
  "default": "",
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "pdftoppmPath",
  "opts": [
   "-ppp",
   "--pdftoppmPath"
  ],
  "nargs": null,
  "type": "str",
  "default": "",
  "choices": null,
  "kind": "_StoreAction"
 },
 {
  "dest": "version",
  "opts": [
   "--version"
  ],
  "kind": "exit0"
 },
 {
  "dest": "writeCropDataToFile",
  "opts": [
   "-wcdf",
   "--writeCropDataToFile"
  ],
  "nargs": null,
  "type": "str",
  "default": "",
  "choices": null,
  "kind": "_StoreAction"
 }
];

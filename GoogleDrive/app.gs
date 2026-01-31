let _currentFolder = null;
const getCurrentFolder = _ => {
  if (!_currentFolder){
    const spreadSheet = SpreadsheetApp.getActiveSpreadsheet()
    const spreadSheetId = spreadSheet.getId()
    const spreadSheetFile = DriveApp.getFileById(spreadSheetId)
    const currentSpreadSheetFolders = spreadSheetFile.getParents()
    _currentFolder = currentSpreadSheetFolders.hasNext()
    ? currentSpreadSheetFolders.next()
    : null
  }
  return _currentFolder
}
const createDeepFolder = (folder, deepPathList) => {
  for (const folderName of deepPathList) {
    const folders = folder.getFoldersByName(folderName)
    folder = folders.hasNext()
      ? folders.next()
      : folder.createFolder(folderName)
  }
  return folder
}

const writeFile = (folder, blob, fileName) => {
  const files = folder.getFilesByName(fileName)
  if (files.hasNext())
  {
    const id = files.next().getId()
    Drive.Files.update({}, id, blob)
    return id
  }
  return folder.createFile(blob).getId()
}

const doPost = e => {
  try {
    const data = JSON.parse(e.postData.getDataAsString())
    const blob = Utilities.newBlob(Utilities.base64Decode(data.blob), data.type, data.name)
    const fileName = data.name
    if (fileName){
      const topFolder = getCurrentFolder()
      const folderList = []
      const m = fileName.match(/(?<year>\d{4})(?<month>\d{2})(?<date>\d{2})/)
      if (m){
        folderList.push(m.groups.year)
        folderList.push(`${m.groups.year}${m.groups.month}`)
      } else {
        const d = new Date()
        const year = d.getFullYear()
        const month = d.getMonth() + 1
        folderList.push(year)
        folderList.push(`${year}${('00' + (month+1)).slice(-2)}`)
      }
      const currentFolder = createDeepFolder(topFolder, folderList)

      writeFile(currentFolder, blob, fileName)

      return ContentService.createTextOutput(JSON.stringify({
        "status": "success"
      })).setMimeType(ContentService.MimeType.JSON)
    } else {
      return ContentService.createTextOutput(JSON.stringify({
        "status": "error",
        "message": `${data.name}`,
      })).setMimeType(ContentService.MimeType.JSON)
    }
  } catch (error){
      return ContentService.createTextOutput(JSON.stringify({
        "status": "error",
        "message": error.toString()
      })).setMimeType(ContentService.MimeType.JSON)
  }
}



import { sendSuccess } from '../utils/apiResponse.js';
import { AppError } from '../utils/AppError.js';
import {
  getPeopleConsentStatus,
  enablePeopleConsent,
  withdrawPeopleConsent,
} from '../services/peopleConsentService.js';
import {
  enqueueInitialPeopleScan,
  getPeopleScanStatus,
} from '../services/peopleScanService.js';
import { wakeFaceProcessingWorker } from '../jobs/faceProcessingWorker.js';
import {
  listUserPeople,
  listPersonMedia,
  renameUserPerson,
  mergeUserPeople,
  splitUserPerson,
  removeFaceFromPerson,
  updatePersonRepresentative,
  deleteUserPerson,
  getPersonAvatarBuffer,
  consolidateDuplicatePeople,
} from '../services/personManagementService.js';

export async function getPreferences(req, res, next) {
  try {
    const status = await getPeopleConsentStatus(req.user.id);
    return sendSuccess(res, status, 200);
  } catch (err) {
    return next(err);
  }
}

export async function updatePreferences(req, res, next) {
  try {
    const { peopleEnabled } = req.body || {};
    if (typeof peopleEnabled !== 'boolean') {
      throw new AppError('peopleEnabled must be a boolean.', 400, 'INVALID_PREFERENCE');
    }

    const result = peopleEnabled
      ? await enablePeopleConsent(req.user.id)
      : await withdrawPeopleConsent(req.user.id);

    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}

export async function startScan(req, res, next) {
  try {
    const result = await enqueueInitialPeopleScan(req.user.id);
    wakeFaceProcessingWorker().catch(() => {});
    return sendSuccess(res, result, 202);
  } catch (err) {
    return next(err);
  }
}

export async function getScanStatus(req, res, next) {
  try {
    const status = await getPeopleScanStatus(req.user.id);
    return sendSuccess(res, status, 200);
  } catch (err) {
    return next(err);
  }
}

export async function listPeople(req, res, next) {
  try {
    const result = await listUserPeople({
      userId: req.user.id,
      limit: req.query?.limit,
      offset: req.query?.offset,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}

export async function getPersonMedia(req, res, next) {
  try {
    const result = await listPersonMedia({
      userId: req.user.id,
      personId: req.params.personId,
      limit: req.query?.limit,
      offset: req.query?.offset,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}

export async function renamePerson(req, res, next) {
  try {
    const result = await renameUserPerson({
      userId: req.user.id,
      personId: req.params.personId,
      name: req.body?.name,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}

export async function mergePeople(req, res, next) {
  try {
    const result = await mergeUserPeople({
      userId: req.user.id,
      sourcePersonId: req.body?.sourcePersonId,
      destinationPersonId: req.body?.destinationPersonId,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}

export async function splitPerson(req, res, next) {
  try {
    const result = await splitUserPerson({
      userId: req.user.id,
      personId: req.params.personId,
      faceIds: req.body?.faceIds,
      createNewPerson: req.body?.createNewPerson,
      newName: req.body?.newName,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}

export async function removePersonFace(req, res, next) {
  try {
    const result = await removeFaceFromPerson({
      userId: req.user.id,
      personId: req.params.personId,
      faceId: req.params.faceId,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}

export async function changePersonRepresentative(req, res, next) {
  try {
    const result = await updatePersonRepresentative({
      userId: req.user.id,
      personId: req.params.personId,
      faceId: req.body?.faceId,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}

export async function deletePerson(req, res, next) {
  try {
    const result = await deleteUserPerson({
      userId: req.user.id,
      personId: req.params.personId,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}

export async function getPersonAvatar(req, res, next) {
  try {
    const buffer = await getPersonAvatarBuffer({
      userId: req.user.id,
      personId: req.params.personId,
    });
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'private, max-age=300, must-revalidate');
    return res.status(200).send(buffer);
  } catch (err) {
    return next(err);
  }
}

export async function consolidatePeople(req, res, next) {
  try {
    const dryRun = req.body?.dryRun !== false;
    const result = await consolidateDuplicatePeople({
      userId: req.user.id,
      dryRun,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}
